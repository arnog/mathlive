import { isMatrixEnvironment } from '../latex-commands/environment-types';
import { RIGHT_DELIM } from '../core/delimiters';
import { Atom, fromJson } from '../core/atom';
import { parseLatex } from '../core/parser';
import { ArrayAtom, isContinuationPrefixJson } from '../atoms/array';
import { LeftRightAtom } from '../atoms/leftright';
import {
  compatibleChain,
  continuationFamily as prefixFamily,
  describeAxisOrder,
  isLogicalConnector,
  isDefinition,
} from '../common/continuation-roles';

export function repeatedOperator(prefix: Atom): Atom {
  if (!isDefinition(prefix.command ?? ''))
    return fromJson(structuredClone(prefix.toJson()));
  const equality = parseLatex('=')[0];
  equality.applyStyle(prefix.style);
  return equality;
}

export function isMembership(parts: readonly Atom[]): boolean {
  const at = parts.findIndex((a) => a.type === 'mrel');
  return (
    at > 0 &&
    ['\\in', '\\notin', '\\ni'].includes(parts[at].command ?? '') &&
    isWholeRootExpression(parts.slice(0, at)) &&
    isWholeRootExpression(parts.slice(at + 1))
  );
}

export function hasCompleteOperand(atoms: readonly Atom[]): boolean {
  // Plain LaTeX delimiters are siblings. Smart fences already own a subtree.
  const closing: string[] = [];
  for (const atom of atoms) {
    if (atom.type === 'mopen') {
      const match = RIGHT_DELIM[atom.command] ?? RIGHT_DELIM[atom.value ?? ''];
      if (!match) return false;
      closing.push(match);
    } else if (atom.type === 'mclose') {
      const match = closing.pop();
      if (!match || (match !== atom.command && match !== atom.value))
        return false;
    }
  }
  if (closing.length) return false;
  const last = atoms[atoms.length - 1];
  if (
    !last ||
    ![
      'mord',
      'mclose',
      'genfrac',
      'surd',
      'leftright',
      'overunder',
      'array',
      'subsup',
      'macro',
      'group',
    ].includes(last.type ?? '')
  )
    return false;
  const all = atoms.flatMap((a) => [a, ...a.children]);
  return !all.some(
    (a) =>
      ['placeholder', 'latex', 'latexgroup', 'composition', 'error'].includes(
        a.type ?? ''
      ) ||
      (a.type === 'genfrac' &&
        (a.hasEmptyBranch('above') || a.hasEmptyBranch('below'))) ||
      (['surd', 'leftright', 'overunder', 'macro', 'group'].includes(
        a.type ?? ''
      ) &&
        a.hasEmptyBranch('body')) ||
      (a.type === 'leftright' && (a as LeftRightAtom).rightDelim === '?') ||
      (a.superscript && a.hasEmptyBranch('superscript')) ||
      (a.subscript && a.hasEmptyBranch('subscript'))
  );
}

export function isSystemFence(atom: Atom | undefined): atom is LeftRightAtom {
  return (
    atom instanceof LeftRightAtom &&
    ['{', '\\{', '\\lbrace'].includes(atom.leftDelim ?? '') &&
    atom.rightDelim === '.'
  );
}

// A matrix or system is one operand at its outer boundary. The inner
// cells keep their own relations and never become axes of the outer chain.
export function isStructuredOperand(atom: Atom | undefined): boolean {
  if (!atom) return false;
  const inner =
    atom instanceof LeftRightAtom && atom.body?.length === 2
      ? atom.body[1]
      : atom;
  if (!(inner instanceof ArrayAtom)) return false;
  if (inner.environmentName === 'cases' || isSystemFence(atom))
    return isCompleteSystem([atom]);
  if (
    !isMatrixEnvironment(inner.environmentName) &&
    !(inner.environmentName === 'array' && atom instanceof LeftRightAtom)
  )
    return false;
  return (
    inner.rowCount > 0 &&
    hasCompleteOperand([atom]) &&
    inner.rows.every((row) =>
      row.every(
        (cell) =>
          cell &&
          hasCompleteOperand(cell.slice(1)) &&
          cell.slice(1).every((a) => a.mode === 'math')
      )
    )
  );
}

export function structuredTerm(parts: readonly Atom[]): boolean {
  return (
    (parts.length === 1 ||
      (parts.length === 3 &&
        parts[2] instanceof ArrayAtom &&
        !!parts[2].operationTarget)) &&
    isStructuredOperand(parts[0])
  );
}

// A relation inside ordinary parentheses belongs to that operand, just
// like the contents of a smart fence. hasCompleteOperand checks pairing.
function outerAtoms(parts: readonly Atom[]): readonly Atom[] {
  if (!parts.some((a) => a.type === 'mopen')) return parts;
  let depth = 0;
  return parts.filter((a) => {
    if (a.type === 'mopen') depth++;
    else if (a.type === 'mclose') depth--;
    return depth === 0;
  });
}

// A boundary deletion must protect authored equations even when their
// operands or operators are outside the grammar for suggesting a new step.
export function hasIndependentRelation(parts: readonly Atom[]): boolean {
  // TeX braces group authored material without introducing a mathematical
  // scope. Do not descend into fractions, radicals or other operands.
  function ungroup(items: readonly Atom[]): readonly Atom[] {
    return items.some((a) => a.type === 'group')
      ? items.flatMap((a) => (a.type === 'group' ? ungroup(a.body ?? []) : [a]))
      : items;
  }
  const content = ungroup(parts).filter(
    (a) => a.type !== 'first' && a.type !== 'spacing'
  );
  // Only unwrap a fence enclosing the entire row. In f(y=2) the
  // parenthesized argument still belongs to the function.
  if (content.length === 1 && content[0].type === 'leftright')
    return hasIndependentRelation(content[0].body ?? []);
  const atoms = outerAtoms(content);
  if (
    content[0]?.type === 'mopen' &&
    atoms.length === 1 &&
    atoms[0] === content[content.length - 1] &&
    atoms[0].type === 'mclose'
  )
    return hasIndependentRelation(content.slice(1, -1));
  const relation = (a: Atom) =>
    a.type === 'mrel' ||
    isDefinition(a.command) ||
    isLogicalConnector(a.command);
  return (
    atoms.length >= 3 &&
    !relation(atoms[0]) &&
    atoms.slice(1, -1).some(relation)
  );
}

function relationOperand(atom: Atom): boolean {
  if (atom instanceof ArrayAtom && atom.operationTarget) return true;
  if (isStructuredOperand(atom)) return true;
  return [atom, ...atom.children].every(
    (a) =>
      a.mode === 'math' &&
      !['array', 'macro', 'text', 'error'].includes(a.type ?? '') &&
      (a.type !== 'mrel' || atom instanceof LeftRightAtom)
  );
}

type CompleteRelation = { left: Atom[]; relation: Atom; right: Atom[] };

/** Expression chains expose only their last relation axis. Every operand
 * remains an actual native subtree; no earlier relation is reordered or copied.
 * The new multi-relation slice is bounded to eight relations / 128 root atoms.
 */
export function completeRelation(
  parts: readonly Atom[],
  allowEmptyOperands = false
): CompleteRelation | undefined {
  const relations = outerAtoms(parts).filter(
    (a) => a.type === 'mrel' || isDefinition(a.command ?? '')
  );
  if (
    !relations.length ||
    relations.length > 8 ||
    !compatibleChain(relations.map((a) => a.command || a.value || '')) ||
    (relations.length > 1 && parts.length > 128) ||
    relations.some(
      (a) =>
        !isContinuationPrefixJson(a.toJson()) ||
        prefixFamily(a.toJson()) !== 'relation'
    )
  )
    return undefined;
  let start = 0;
  for (const boundary of [...relations, undefined]) {
    const end = boundary ? parts.indexOf(boundary) : parts.length;
    const operand = parts.slice(start, end);
    if (
      (!hasCompleteOperand(operand) &&
        !(
          allowEmptyOperands &&
          relations.length === 1 &&
          operand.length === 0
        )) ||
      !outerAtoms(operand).every(relationOperand)
    )
      return undefined;
    start = end + 1;
  }
  const relation = relations[relations.length - 1];
  const at = parts.indexOf(relation);
  return { left: parts.slice(0, at), relation, right: parts.slice(at + 1) };
}

/** A declared braced native system is a whole proposition. Its equation rows
 * remain in the inner scope; no variable or relation is promoted to an outer lane.
 */
export function isCompleteSystem(parts: readonly Atom[]): boolean {
  if (parts.length !== 1 || !hasCompleteOperand(parts)) return false;
  const atom = parts[0];
  let array: ArrayAtom | undefined;
  if (atom instanceof ArrayAtom && atom.environmentName === 'cases')
    array = atom;
  else if (isSystemFence(atom)) {
    const inner = atom.body?.filter((a) => a.type !== 'first') ?? [];
    if (
      inner.length === 1 &&
      inner[0] instanceof ArrayAtom &&
      ['array', 'cases'].includes(inner[0].environmentName)
    )
      array = inner[0];
  }
  return (
    !!array &&
    array.rowCount > 0 &&
    array.rows.every(
      (row) =>
        !!completeRelation(
          row.flatMap((cell) => cell?.filter((a) => a.type !== 'first') ?? [])
        )
    )
  );
}

/** An opaque whole mathematical term needs no semantic relation inference. */
export function isWholeRootExpression(
  parts: readonly Atom[],
  existingRoot = false
): boolean {
  return (
    parts.length > 0 &&
    parts.length <= 128 &&
    hasCompleteOperand(parts) &&
    parts.every((a) => a.mode === 'math') &&
    // Raw Boolean/ampersand shortcuts retain native Enter behavior until their
    // role is admitted. An explicitly chosen root row needs no role inference.
    (existingRoot ||
      !parts.some(
        (a) =>
          ['\\land', '\\wedge', '\\lor', '\\vee', '\\&'].includes(
            a.command ?? ''
          ) || a.value === '&'
      )) &&
    !parts.some(
      (a) => a.type === 'mrel' || isContinuationPrefixJson(a.toJson())
    ) &&
    parts
      .flatMap((a) => [a, ...a.children])
      .every(
        (a) =>
          !['error', 'latex', 'latexgroup', 'composition'].includes(
            a.type ?? ''
          )
      )
  );
}

// In a logical step, a trailing text run can describe the preceding
// expression. Keep it in the same cell, outside the operator grammar.
export function hasTextPredicate(parts: readonly Atom[]): boolean {
  const start = parts.findIndex((a) => a.mode === 'text');
  if (
    start <= 0 ||
    !parts.slice(start).every((a) => a.type === 'text' && a.value)
  )
    return false;
  let end = start;
  while (
    end &&
    parts[end - 1].type === 'spacing' &&
    parts[end - 1].command !== '\\qquad'
  )
    end--;
  const math = parts.slice(0, end);
  return isWholeRootExpression(math) && outerAtoms(math).every(relationOperand);
}

// A quantified domain and the statement after its comma belong to the
// same proposition. The membership sign is not a continuation axis.
export function quantifiedStatement(parts: readonly Atom[]): boolean {
  if (!['\\forall', '\\exists'].includes(parts[0]?.command ?? '')) return false;
  const comma = outerAtoms(parts).find(
    (a) => a.type === 'mpunct' && a.value === ','
  );
  if (!comma) return false;
  const at = parts.indexOf(comma);
  return (
    isMembership(parts.slice(1, at)) && !!completeRelation(parts.slice(at + 1))
  );
}

type NaturalRootPlan = {
  logical: Atom | undefined;
  logicals: Atom[];
  right: CompleteRelation | undefined;
  activePrefix: Atom;
  initialCells: (readonly Atom[])[];
};

export function naturalRootPlan(
  atoms: readonly Atom[],
  { leadingConnector = false, allowEmptyOperands = true } = {}
): NaturalRootPlan | undefined {
  if (atoms.length === 1 && isContinuationPrefixJson(atoms[0].toJson()))
    return undefined;
  if (leadingConnector && !isLogicalConnector(atoms[0]?.command)) {
    const prefix = atoms[0];
    if (
      !prefix ||
      !isContinuationPrefixJson(prefix.toJson()) ||
      !isWholeRootExpression(atoms.slice(1)) ||
      !outerAtoms(atoms.slice(1)).every(relationOperand)
    )
      return undefined;
    return {
      logical: undefined,
      logicals: [],
      right: undefined,
      activePrefix: prefix,
      initialCells: [[], atoms.slice()],
    };
  }
  const logicals = outerAtoms(atoms).filter((a) =>
    isLogicalConnector(a.command ?? '')
  );
  const segments: (readonly Atom[])[] = [];
  let start = 0;
  for (const logical of logicals) {
    const index = atoms.indexOf(logical);
    segments.push(atoms.slice(start, index));
    start = index + 1;
  }
  segments.push(atoms.slice(start));
  const rightParts = segments[segments.length - 1];
  const right = completeRelation(
    rightParts,
    !logicals.length && allowEmptyOperands
  );
  const proposition = (parts: readonly Atom[]) =>
    isMembership(parts) || structuredTerm(parts);
  // A logical connector joins expressions, even without an inner relation.
  // Never infer an axis from a bare operator or a gap inside a chain.
  const validSide = (parts: readonly Atom[]) =>
    !!completeRelation(parts) ||
    proposition(parts) ||
    (logicals.length > 0 &&
      (hasTextPredicate(parts) || quantifiedStatement(parts))) ||
    (isWholeRootExpression(parts) &&
      outerAtoms(parts).every(relationOperand)) ||
    (allowEmptyOperands && logicals.length === 1 && !parts.length);
  if (
    logicals.some((a) => !isContinuationPrefixJson(a.toJson())) ||
    (!right && !(logicals.length && validSide(rightParts))) ||
    segments
      .slice(leadingConnector ? 1 : 0, -1)
      .some((parts) => !validSide(parts)) ||
    describeAxisOrder([
      ...logicals.map((a) => prefixFamily(a.toJson())),
      ...(right ? ['relation'] : []),
    ]).kind !== 'ordered'
  )
    return undefined;
  const logical = logicals[0];
  const activePrefix = logical ?? right!.relation;
  if (!isContinuationPrefixJson(activePrefix.toJson())) return undefined;
  // Only the first axis exists physically until explicit descent requests more.
  const initialCells = logical
    ? [segments[0], atoms.slice(atoms.indexOf(logical))]
    : [right!.left, [right!.relation, ...right!.right]];
  return { logical, logicals, right, activePrefix, initialCells };
}
