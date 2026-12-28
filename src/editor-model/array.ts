import {
  hasCompleteOperand,
  hasTextPredicate,
  quantifiedStatement,
  hasIndependentRelation,
  completeRelation,
  isWholeRootExpression,
  isCompleteSystem,
  isStructuredOperand,
  structuredTerm,
  naturalRootPlan,
  isMembership,
  repeatedOperator,
} from './continuation-grammar';
import {
  isLogicalConnector,
  isContinuationCommand,
} from '../common/continuation-roles';
import { charToLatex } from '../latex-commands/definitions-utils';
import { MAX_LATEX_INPUT_LENGTH } from '../core/latex-limits';
import { Atom, isCellBranch, fromJson } from '../core/atom';
import { parseLatex } from '../core/parser';

import { register as registerCommand } from '../editor/commands';

import type { _Model } from './model-private';
import { ArrayAtom, isContinuationPrefixJson } from '../atoms/array';
import {
  Environment,
  TabularEnvironment,
  Style,
  InsertOptions,
} from '../public/core-types';
import { makeEnvironment } from '../latex-commands/environments';
import {
  isCasesEnvironment,
  isMatrixEnvironment,
} from '../latex-commands/environment-types';
import { PlaceholderAtom } from '../atoms/placeholder';
import { TextAtom } from '../atoms/text';
import {
  rootRowComment,
  rootMathEnd,
  commentPair,
  inlineRowComment,
  rawRootComment,
  literalCommentTail,
  isRowCommentCell,
} from '../atoms/root-comment';
import { SpacingAtom } from '../atoms/spacing';
import { LeftRightAtom } from '../atoms/leftright';
import { range } from './selection-utils';
import { isWithinUnlockedPrompt } from './prompt-utils';
import type { AtomJson } from '../core/types';
import {
  Control,
  decide,
  continuationFamily,
  describeAxisOrder,
  type State as ContinuationState,
  type Event as ContinuationEvent,
  type Family,
} from './continuation-kernel';
import type { GeneratedContinuation } from '../atoms/array';
export * from './array-utils';

function continuationSelectionEditable(model: _Model): boolean {
  return !!model.mathfield && model.mathfield.isSelectionEditable !== false;
}

/**
 * Return the first and last siblings of the current cell
 */

function cellSiblings(model: _Model): [Atom, Atom] {
  let atom: Atom | undefined = model.at(model.position);

  while (atom && !isCellBranch(atom.parentBranch)) atom = atom.parent!;

  return [atom.firstSibling, atom.lastSibling];
}

/**
 * If we're inside an array, return that parent array.
 *
 * Otherwise, consider creating an array based on the context (sibling atoms).
 *
 * If at root, create a `lines` environment.
 * If left sibling is `(` (or `\left( with matching \right))`) create a `pmatrix`
 * If left sibling is `[` create a `bmatrix`
 * If left sibling is { create a `cases`
 * If left sibling is \vert `vmatrix`
 * If left sibling is \Vert `Vmatrix`
 * If other \left\right create a matrix (inside the left-right)
 *
 * If inside a leftright, use the content of the leftright as the initial cell
 */
function parentArray(
  model: _Model,
  where: 'after row' | 'before row' | 'after column' | 'before column'
): [ArrayAtom | undefined, [row: number, col: number]] {
  let atom: Atom | undefined = model.at(model.position);

  while (atom && !(atom.parent instanceof ArrayAtom)) atom = atom.parent;

  //
  // Conversion:
  // if we are in an array, but the addition of cell is not compatible,
  // change the array type
  //
  //
  if (atom?.type === 'array') {
    const array = atom as ArrayAtom;
    if (array.environmentName === 'lines') {
      // Convert to `split` if adding columns
      // @todo
    }
  }

  //
  // If no array was found, try to create one
  //
  if (!atom || !(atom.parent instanceof ArrayAtom)) {
    const cursor = model.at(model.position);
    atom = cursor;

    //
    // 1/ Handle insertion at the root (when the root is not already an array)
    //
    if (!atom.parent!.parent) {
      let secondCell = model.extractAtoms([model.position, model.lastOffset]);
      let firstCell = model.extractAtoms([0, model.position]);

      let array: ArrayAtom;
      if (where.endsWith('column')) {
        if (firstCell.length === 0) firstCell = placeholderCell();
        if (secondCell.length === 0) secondCell = placeholderCell();
        array = makeEnvironment('split', [[firstCell, secondCell]]);
        model.root = array;
        if (isPlaceholderCell(array, 0, 0)) selectCell(model, array, 0, 0);
        else if (isPlaceholderCell(array, 0, 1)) selectCell(model, array, 0, 1);
        else model.position = model.offsetOf(cursor);
      } else {
        // if (firstCell.length === 0) firstCell = emptyCell();
        // if (secondCell.length === 0) secondCell = emptyCell();
        array = makeEnvironment('lines', [[firstCell], [secondCell]]);
        model.root = array;
        // if (isPlaceholderCell(array, 0, 0)) selectCell(model, array, 0, 0);
        // else if (isPlaceholderCell(array, 1, 0)) selectCell(model, array, 1, 0);
        // else
        // Select the second line
        selectCell(model, array, 1, 0);
      }

      // We've created the environment and the cells, no need to add a row/column, so return undefined
      return [undefined, [0, 0]];
    }

    //
    // 2/ Are we inside a \left...\right...?
    //
    if (atom.parent instanceof LeftRightAtom) {
      const parent = atom.parent;
      let secondCell = model.extractAtoms([
        model.position,
        model.offsetOf(parent.lastChild),
      ]);
      let firstCell = model.extractAtoms([
        model.offsetOf(parent.firstChild),
        model.position,
      ]);
      if (firstCell.length === 0) firstCell = placeholderCell();
      if (secondCell.length === 0) secondCell = placeholderCell();

      let envName: Environment = 'pmatrix';
      const lDelim = parent.leftDelim;
      const rDelim = parent.rightDelim;
      if (lDelim === '(' && (rDelim === ')' || rDelim === '?'))
        envName = 'pmatrix';
      else if (
        (lDelim === '[' || lDelim === '\\lbrack') &&
        (rDelim === ']' || rDelim === '\\rbrack' || rDelim === '?')
      )
        envName = 'bmatrix';
      else if (lDelim === '\\vert' && rDelim === '\\vert') envName = 'vmatrix';
      else if (lDelim === '\\Vert' && rDelim === '\\Vert') envName = 'Vmatrix';
      else if (
        (lDelim === '{' || lDelim === '\\lbrace') &&
        (rDelim === '.' || rDelim === '?')
      )
        envName = 'cases';

      const array = makeEnvironment(
        envName,
        where.endsWith('column')
          ? [[firstCell, secondCell]]
          : [[firstCell], [secondCell]]
      );

      parent.parent!.addChildBefore(array, parent);
      parent.parent!.removeChild(parent);
      if (isPlaceholderCell(array, 0, 0)) selectCell(model, array, 0, 0);
      else if (where.endsWith('column')) {
        if (isPlaceholderCell(array, 0, 1)) selectCell(model, array, 0, 1);
        else model.position = model.offsetOf(atom);
      } else {
        if (isPlaceholderCell(array, 1, 0)) selectCell(model, array, 1, 0);
        else model.position = model.offsetOf(atom);
      }

      return [undefined, [0, 0]];
    }
  }

  return atom && atom.parent instanceof ArrayAtom
    ? [atom.parent, atom.parentBranch! as [number, number]]
    : [undefined, [0, 0]];
}

function isPlaceholderCell(
  array: ArrayAtom,
  row: number,
  column: number
): boolean {
  // const pos = model.offsetOf(array.getCell(row, column)![1]);
  // return pos >= 0 && model.at(pos).type === 'placeholder';
  const cell = array.getCell(row, column);
  if (cell?.length !== 2) return false;
  return cell[1].type === 'placeholder';
}

function cellRange(
  model: _Model,
  array: ArrayAtom,
  row: number,
  column: number
): [number, number] | number {
  const cell = array.getCell(row, column);
  if (!cell) return -1;
  return [model.offsetOf(cell[0]), model.offsetOf(cell[cell.length - 1])];
}

function selectCell(
  model: _Model,
  array: ArrayAtom,
  row: number,
  column: number
) {
  const range = cellRange(model, array, row, column);
  if (typeof range !== 'number') model.setSelection(range);
}

function setPositionInCell(
  model: _Model,
  array: ArrayAtom,
  row: number,
  column: number,
  pos: 'start' | 'end'
) {
  const cell = array.getCell(row, column);
  if (!cell) return;
  model.setPositionHandlingPlaceholder(
    model.offsetOf(cell[pos === 'start' ? 0 : cell.length - 1])
  );
}

/** The enclosing edit owns history; retain native placeholder selection
 * without replacing its pre-edit selection while choosing the destination.
 */
function setStructuralPosition(model: _Model, position: number): void {
  const atom = model.at(position);
  if (atom.type === 'placeholder') model.setSelection(position - 1, position);
  else if (atom.rightSibling?.type === 'placeholder')
    model.setSelection(position, position + 1);
  else model.position = position;
}

/**
 * Internal primitive to add a column/row in an array.
 * Insert an array if necessary.
 */
function addCell(
  model: _Model,
  where: 'after row' | 'before row' | 'after column' | 'before column'
): void {
  const [arrayAtom, [row, column]] = parentArray(model, where);
  if (!arrayAtom) return;

  switch (where) {
    case 'after row': {
      arrayAtom.addRowAfter(row);
      const cell = arrayAtom.getCell(row + 1, 0)!;
      setStructuralPosition(model, model.offsetOf(cell[cell.length - 1]));
      break;
    }

    case 'after column':
      if (arrayAtom.maxColumns <= arrayAtom.colCount) {
        model.announce('plonk');
        return;
      }
      arrayAtom.addColumnAfter(column);
      setStructuralPosition(
        model,
        model.offsetOf(arrayAtom.getCell(row, column + 1)![0])
      );
      break;

    case 'before row':
      arrayAtom.addRowBefore(row);
      setStructuralPosition(
        model,
        model.offsetOf(arrayAtom.getCell(row, 0)![0])
      );
      break;

    case 'before column':
      if (arrayAtom.maxColumns <= arrayAtom.colCount) {
        model.announce('plonk');
        return;
      }
      arrayAtom.addColumnBefore(column);
      setStructuralPosition(
        model,
        model.offsetOf(arrayAtom.getCell(row, column)![0])
      );
      break;
  }
}

// An editable answer does not confer permission to edit its enclosing array.
function canEditArray(model: _Model, array: ArrayAtom | undefined): boolean {
  return (
    !model.mathfield.readOnly || (!!array && isWithinUnlockedPrompt(array))
  );
}

/** Find the innermost native array without converting or crossing its scope. */
function currentArrayCell(
  model: _Model
): [ArrayAtom, number, number] | undefined {
  let atom: Atom | undefined = model.at(model.position);
  while (atom) {
    if (model.mathfield.readOnly && atom.type === 'prompt') return undefined;
    if (atom.parent instanceof ArrayAtom && isCellBranch(atom.parentBranch))
      return [atom.parent, atom.parentBranch[0], atom.parentBranch[1]];
    atom = atom.parent;
  }
  return undefined;
}

type AlignedatEdit =
  | 'pair-before'
  | 'pair-after'
  | 'pair-remove'
  | 'row-before'
  | 'row-after'
  | 'row-remove'
  | 'cell-clear';
function editAlignedat(model: _Model, operation: AlignedatEdit): boolean {
  const cell = currentArrayCell(model);
  if (
    !cell ||
    (cell[0].environmentName !== 'alignedat' &&
      !(
        operation.startsWith('row-') &&
        isMatrixEnvironment(cell[0].environmentName)
      )) ||
    (!model.selectionIsCollapsed &&
      !(
        operation.startsWith('row-') &&
        isMatrixEnvironment(cell[0].environmentName)
      ))
  )
    return false;
  const [array, row, col] = cell,
    pair = Math.floor(col / 2);
  if (
    (operation.startsWith('pair-') &&
      operation !== 'pair-remove' &&
      array.colCount >= 8) ||
    (operation === 'pair-remove' && array.colCount <= 2) ||
    (operation === 'row-remove' && array.rowCount <= array.minRows) ||
    (operation === 'cell-clear' && array.getCell(row, col)!.length === 1)
  )
    return false;
  const inputType =
    operation.endsWith('remove') || operation === 'cell-clear'
      ? 'deleteContent'
      : 'insertText';
  return runAlignmentEdit(
    model,
    () => {
      let targetRow = row,
        targetCol = col;
      if (operation === 'pair-before' || operation === 'pair-after') {
        const index = pair + (operation === 'pair-after' ? 1 : 0);
        array.insertColumnPair(index);
        targetCol = 2 * index;
      } else if (operation === 'pair-remove') {
        array.removeColumnPair(pair);
        targetCol = Math.min(2 * pair, array.colCount - 2);
      } else if (operation === 'row-before') array.addRowBefore(row);
      else if (operation === 'row-after') {
        array.addRowAfter(row);
        targetRow = row + 1;
      } else if (operation === 'row-remove') {
        array.removeRow(row);
        targetRow = Math.min(row, array.rowCount - 1);
      } else array.setCell(row, col, []);
      if (
        isMatrixEnvironment(array.environmentName) &&
        operation.startsWith('row-')
      ) {
        if (operation === 'row-remove') targetRow = Math.max(0, row - 1);
        else targetCol = 0;
      }
      const target = array.getCell(targetRow, targetCol)!;
      const targetOffset = model.offsetOf(
        target[
          isMatrixEnvironment(array.environmentName) &&
          operation === 'row-remove'
            ? target.length - 1
            : 0
        ]
      );
      const destination = model.at(targetOffset);
      if (
        isMatrixEnvironment(array.environmentName) &&
        (destination.type === 'placeholder' ||
          destination.rightSibling?.type === 'placeholder')
      ) {
        const offset =
          destination.type === 'placeholder' ? targetOffset : targetOffset + 1;
        // Same native placeholder range as setPositionHandlingPlaceholder, without
        // replacing the pre-edit selection in the transaction's prior snapshot.
        model.setSelection(offset - 1, offset);
      } else model.position = targetOffset;
    },
    inputType
  );
}

/** Insert a whole pair before the pair containing the caret, within alignedat. */
export function addColumnPairBefore(model: _Model): boolean {
  return editAlignedat(model, 'pair-before');
}
/** Insert a whole pair after the pair containing the caret, within alignedat. */
export function addColumnPairAfter(model: _Model): boolean {
  return editAlignedat(model, 'pair-after');
}
/** Remove the current pair (including its contents); retain at least one pair. */
export function removeColumnPair(model: _Model): boolean {
  return editAlignedat(model, 'pair-remove');
}
/** Clear just the active alignedat cell, retaining its authored structural slot. */
export function clearArrayCell(model: _Model): boolean {
  if (currentArrayCell(model)?.[0].isRootPropositionStack)
    return editRootRow(model, 'clear');
  return editAlignedat(model, 'cell-clear');
}

/** Declared logical axes in authored order, followed by at most one relation. */
function continuationLanes(
  array: ArrayAtom,
  throughRow: number
): { col: number; prefix: AtomJson }[] | undefined {
  const lanes: { col: number; prefix: AtomJson }[] = [];
  for (let col = 1; col < array.colCount; col += 2) {
    let prefix: AtomJson | undefined;
    let comment = false;
    for (let row = throughRow; row >= 0; row--) {
      const actual = array.getCell(row, col)!;
      const content = (inlineRowComment(array, actual)?.math ?? actual).filter(
        (a) => a.type !== 'first'
      );
      const first = content[0];
      if (!first) continue;
      if (isContinuationPrefixJson(first.toJson())) {
        if (
          comment ||
          (prefix && prefixFamily(prefix) !== prefixFamily(first.toJson()))
        )
          return undefined;
        prefix ??= structuredClone(first.toJson());
      } else {
        if (prefix || !isRowCommentCell(actual)) return undefined;
        comment = true;
      }
    }
    if (prefix) lanes.push({ col, prefix });
  }
  if (
    describeAxisOrder(lanes.map((lane) => prefixFamily(lane.prefix))).kind !==
    'ordered'
  )
    return undefined;
  return lanes;
}

function compatibleLaneHistory(
  array: ArrayAtom,
  throughRow: number,
  col: number,
  prefix: AtomJson
): boolean {
  for (let row = 0; row <= throughRow; row++) {
    const actual = array.getCell(row, col);
    const first = actual
      ? (inlineRowComment(array, actual)?.math ?? actual)[1]
      : undefined;
    if (!first) continue;
    if (
      !isContinuationPrefixJson(first.toJson()) ||
      prefixFamily(first.toJson()) !== prefixFamily(prefix)
    )
      return false;
  }
  return true;
}

function prefixFamily(prefix: AtomJson): Family {
  return continuationFamily(prefix);
}
function prefixSymbol(prefix: AtomJson): string {
  return String(prefix.command || prefix.value);
}

function nativeArrayScope(array: ArrayAtom): string {
  const path: unknown[] = [];
  for (let a: Atom = array; a.parent; a = a.parent)
    path.unshift([a.parentBranch, a.siblings.indexOf(a)]);
  return 'native:' + JSON.stringify(path);
}

// A rejected plan can still name the rule that produced it.
function acceptedDecision(state: ContinuationState, event: ContinuationEvent) {
  const decision = decide(state, event);
  return decision.disposition === 'model_only' ? decision : undefined;
}

/** Ephemeral structural projection, not durable global semantic IDs. */
function continuationState(
  model: _Model,
  array: ArrayAtom,
  row: number,
  col: number,
  prefix: AtomJson,
  pending?: GeneratedContinuation
): ContinuationState | undefined {
  const scope = nativeArrayScope(array);
  if (isRootBlock(model, array))
    return rootBlockState(array, row, scope, pending);
  const lanes = (
    pending?.lanePrefixes ??
    continuationLanes(array, pending ? row - 1 : row) ?? [{ col, prefix }]
  ).map((lane) =>
    lane.col === col && !pending?.root ? { col, prefix } : lane
  );
  if (
    lanes.some(
      (lane) =>
        !compatibleLaneHistory(
          array,
          pending ? row - 1 : row,
          lane.col,
          lane.prefix
        )
    )
  )
    return undefined;
  const active = pending?.root
    ? 0
    : lanes.findIndex((lane) => lane.col === col) + 1;
  const returnActive = pending
    ? lanes.findIndex(
        (lane) =>
          lane.col === (pending.returnAxisCol ?? pending.returnCol ?? col)
      ) + 1
    : active;
  if ((!pending?.root && active < 1) || returnActive < 1) return undefined;
  const axes: ContinuationState['axes'] = [
    { id: scope + ':root', scope, family: 'root', symbol: null },
    ...lanes.map((lane) => ({
      id: scope + ':col:' + lane.col,
      scope,
      family: prefixFamily(lane.prefix),
      symbol: prefixSymbol(lane.prefix),
    })),
  ];
  return {
    scope,
    axes,
    active,
    context: 'eligible',
    control: pending
      ? pending.root || pending.phase === 'prefix'
        ? Control.suggested
        : Control.cleared
      : Control.complete,
    caret: pending
      ? active === 0
        ? 'root:start'
        : axes[active].id + ':start'
      : JSON.stringify([row, col, array.getCell(row, col)!.length - 1]),
    pending: pending
      ? {
          id: 'pending:' + scope,
          origin: 'generated',
          text: '',
          operator:
            pending.root || pending.phase === 'empty'
              ? null
              : prefixSymbol(prefix),
          returnCaret: JSON.stringify([
            row - 1,
            pending.returnCol ?? col,
            pending.returnIndex,
          ]),
          returnActive,
        }
      : null,
  };
}

/** Provenance only: annotation edits must not invalidate an unchanged math
 * return boundary. The original full-cell witness remains for legacy states.
 */
function inlineReturnWitness(
  array: ArrayAtom,
  cell: readonly Atom[]
): Pick<GeneratedContinuation, 'returnMathCell'> {
  const tail =
    array.environmentName === 'alignedat'
      ? inlineRowComment(array, cell)
      : undefined;
  if (!tail) return {};
  const value = Atom.serialize(tail.math, { defaultMode: 'math' });
  return value.length <= MAX_LATEX_INPUT_LENGTH
    ? { returnMathCell: value }
    : {};
}

/** Upgrade a legacy whole-cell witness only while an annotation-only command
 * proves that the previous native math and return index are unchanged.
 */
function preserveCommentReturn(
  array: ArrayAtom,
  row: number,
  col: number,
  math: readonly Atom[],
  state: GeneratedContinuation | undefined
): GeneratedContinuation | undefined {
  if (
    !state ||
    state.returnMathCell !== undefined ||
    array.environmentName !== 'alignedat' ||
    array.colCount !== 8 ||
    col !== 7 ||
    state.col !== 7 ||
    state.row !== row + 1 ||
    (state.returnCol ?? state.col) !== col ||
    state.returnIndex >= math.length ||
    state.returnCell !==
      Atom.serialize(array.getCell(row, col), { defaultMode: 'math' })
  )
    return state;
  const value = Atom.serialize(math, { defaultMode: 'math' });
  return value.length <= MAX_LATEX_INPUT_LENGTH
    ? { ...state, returnMathCell: value }
    : state;
}

/** Continue a chosen alignedat lane or a supported natural root relation.
 * The optional keyboard adapter owns keys; mid-row splitting is separate.
 */
export function continueAlignedRow(model: _Model): boolean {
  return continueRow(model);
}

// Preserve host focus traversal and submission in a single expression.
// Commands remain available explicitly, including the comment shortcut.
function allowsRowKeys(model: _Model, continuing = false): boolean {
  if (
    model.mathfield.options?.experimentalRowContinuation !== 'auto' ||
    currentArrayCell(model) ||
    rawRootComment(model.root)
  )
    return true;
  const parts = model.root.body?.slice(1) ?? [];
  return (
    parts.length <= 128 &&
    (isMembership(parts) ||
      (continuing ? structuredTerm(parts) : isCompleteSystem(parts)) ||
      !!naturalRootPlan(parts, { allowEmptyOperands: continuing }))
  );
}

/** Read-only eligibility used before consuming an optional keyboard action. */
export function canContinueAlignedRow(model: _Model): boolean {
  return allowsRowKeys(model, true) && continueRow(model, true);
}

// Tab or imported alignment can split a single predicate across cells.
// Its logical connector owns the step, but cancellation returns to the
// actual end of the predicate. A relation-only row keeps its own axis.
function stepColumn(
  array: ArrayAtom,
  row: number,
  col: number,
  cell: readonly Atom[]
): number {
  if (array.environmentName !== 'alignedat' || col < 3) return col;
  const outer = array.getCell(row, col - 2);
  if (!outer || !isLogicalConnector(outer[1]?.command)) return col;
  const left = array.getCell(row, col - 1)!;
  // Two populated operands on opposite sides of an alignment boundary
  // are independent. Never concatenate them into an implicit product.
  if (outer.length > 2 && left.length > 1) return col;
  const operand = outer.length > 2 ? outer.slice(2) : left.slice(1);
  return completeRelation([...operand, ...cell.slice(1)]) ? col - 2 : col;
}

// Enter from the equation and from its comment must recognize the same step.
function alignedStep(
  array: ArrayAtom,
  row: number,
  col: number,
  cell: readonly Atom[]
) {
  if (array.environmentName !== 'alignedat') return undefined;
  if (col % 2 === 0) {
    // A standalone logical sign may own a predicate in the next left cell.
    if (col < 2 || array.getCell(row, col + 1)?.length !== 1) return undefined;
    const sign = array.getCell(row, col - 1);
    const rhs = cell.slice(1);
    if (
      sign?.length !== 2 ||
      !isLogicalConnector(sign[1].command) ||
      !(
        isWholeRootExpression(rhs) ||
        completeRelation(rhs) ||
        isMembership(rhs)
      )
    )
      return undefined;
    return { step: col - 1, prefix: sign[1], relation: undefined };
  }
  const lhs = array.getCell(row, col - 1)!.slice(1);
  const prefix = cell[1];
  if (
    !isContinuationPrefixJson(prefix?.toJson()) ||
    (lhs.length &&
      (!hasCompleteOperand(lhs) ||
        isContinuationPrefixJson(lhs[lhs.length - 1].toJson())))
  )
    return undefined;
  const rhs = cell.slice(2);
  const logical = isLogicalConnector(prefix.command);
  const relation = logical ? completeRelation(rhs) : undefined;
  if (logical && (hasTextPredicate(rhs) || quantifiedStatement(rhs)))
    return { step: col, prefix, relation: undefined };
  const predicate = relation || (logical && isMembership(rhs));
  if (
    (rhs.length
      ? !hasCompleteOperand(rhs)
      : !lhs.length || array.continuationOrigin) ||
    rhs.some(
      (a) =>
        (!predicate &&
          (a.type === 'mrel' || isContinuationPrefixJson(a.toJson()))) ||
        a.type === 'placeholder' ||
        a.mode !== 'math'
    )
  )
    return undefined;
  return { step: stepColumn(array, row, col, cell), prefix, relation };
}

function continueRow(model: _Model, checkOnly = false): boolean {
  if (
    model.mode !== 'math' ||
    !continuationSelectionEditable(model) ||
    !model.selectionIsCollapsed ||
    model.atoms.some((a) => ['composition', 'latex'].includes(a.type ?? ''))
  )
    return false;
  const location = currentArrayCell(model);
  if (!location) return continueNaturalRoot(model, checkOnly);
  const [array, row, col] = location;
  if (isRootBlock(model, array))
    return continueRootBlock(model, array, row, checkOnly);
  if (col === 0 && canPromoteRootRow(model, array, row))
    return promoteRootRow(model, array, row, checkOnly);
  const actualCell = array.getCell(row, col)!;
  const cell = inlineRowComment(array, actualCell)?.math ?? actualCell;
  const cursor = model.at(model.position);
  if (
    array.generatedContinuation ||
    cursor.parent !== array ||
    cursor !== cell[cell.length - 1]
  )
    return false;
  const plan = alignedStep(array, row, col, cell);
  if (!plan) return false;
  const { step, prefix, relation } = plan;
  // Move a completed predicate to its existing relation lane in the same edit.
  const relationCol = col + 2;
  const followingLane =
    relation &&
    continuationLanes(array, row)?.find((lane) => lane.col === relationCol);
  const relationCell = array.getCell(row, relationCol);
  const relationComment = relationCell
    ? inlineRowComment(array, relationCell)
    : undefined;
  const logical =
    followingLane &&
    prefixFamily(followingLane.prefix) === 'relation' &&
    array.getCell(row, col + 1)?.length === 1 &&
    (relationComment?.math ?? relationCell)?.length === 1
      ? relation
      : undefined;
  const operator = array.getCell(row, step)![1];
  const state = continuationState(model, array, row, step, operator.toJson());
  const decision = state
    ? acceptedDecision(state, { type: 'continue' })
    : undefined;
  if (
    decision?.chosen !== 'continue' ||
    decision.after.active !== state!.active ||
    decision.after.pending?.operator !== prefixSymbol(operator.toJson())
  )
    return false;
  if (checkOnly) return true;
  const writtenOrigin =
    array.continuationOrigin ?? array.rowContinuationOrigin(row, col);
  const provenance = {
    version: 1 as const,
    row: row + 1,
    col: step,
    phase: 'prefix' as const,
    ...inlineReturnWitness(array, actualCell),
  };
  const repeated = repeatedOperator(operator);
  return runAlignmentEdit(
    model,
    () => {
      if (logical) {
        array.setCell(row, col, [prefix, ...logical.left]);
        array.setCell(row, relationCol, [
          logical.relation,
          ...logical.right,
          ...(relationComment?.comment ?? []),
        ]);
      }
      array.addRowAfter(row);
      if (
        writtenOrigin?.row === row &&
        writtenOrigin.col === col &&
        JSON.stringify(writtenOrigin.prefix) === JSON.stringify(prefix.toJson())
      )
        array.rememberRowContinuation(writtenOrigin);
      array.setCell(row + 1, step, [repeated]);
      model.position = model.offsetOf(repeated);
      const returnCol = logical ? relationCol : col;
      const returnCell = array.getCell(row, returnCol)!;
      const returnMath =
        inlineRowComment(array, returnCell)?.math ?? returnCell;
      array.generatedContinuation = {
        ...provenance,
        lanePrefixes: continuationLanes(array, row),
        prefix: repeated.toJson(),
        returnCol,
        returnAxisCol: step,
        returnIndex: returnMath.length - 1,
        returnCell: Atom.serialize(array.getCell(row, returnCol)!, {
          defaultMode: 'math',
        }),
      };
    },
    'insertLineBreak'
  );
}

function continueWholeRoot(
  model: _Model,
  parts: readonly Atom[],
  checkOnly: boolean,
  comment: readonly Atom[] = []
): boolean {
  const scope = 'native:root';
  const state: ContinuationState = {
    scope,
    axes: [{ id: scope + ':root', scope, family: 'root', symbol: null }],
    active: 0,
    control: Control.complete,
    context: 'eligible',
    caret: JSON.stringify(['body', parts.length]),
    pending: null,
  };
  if (acceptedDecision(state, { type: 'continue' })?.chosen !== 'continue')
    return false;
  if (checkOnly) return true;
  return runAlignmentEdit(model, () => {
    model.root.removeBranch('body');
    const board = makeEnvironment(
      'gathered',
      [[[...parts, ...comment]], [[]]],
      []
    );
    model.root.body = [board];
    model.mode = 'math';
    model.position = model.offsetOf(board.getCell(1, 0)![0]);
  });
}

/** Natural-input grammar: complete relation/system predicates joined by bounded ordered logical arrows.
 * Native subtrees, not source splitting, determine proposition boundaries.
 */
function continueNaturalRoot(model: _Model, checkOnly: boolean): boolean {
  const root = model.root,
    annotation = rawRootComment(root);
  const atoms =
    (annotation?.math ?? root.body)?.filter((a) => a.type !== 'first') ?? [];
  const fromComment =
    annotation && activeRawComment(model) && model.selectionIsCollapsed;
  if (
    atoms.length > 128 ||
    (model.at(model.position) !== atoms[atoms.length - 1] && !fromComment) ||
    model.at(model.position).parent !== root
  )
    return false;
  if (
    atoms.length === 1 &&
    atoms[0] instanceof ArrayAtom &&
    isRootBlock(model, atoms[0])
  )
    return continueRootBlock(model, atoms[0], atoms[0].rowCount - 1, checkOnly);
  if (
    (!atoms.length && annotation) ||
    isWholeRootExpression(atoms) ||
    isMembership(atoms)
  )
    return continueWholeRoot(model, atoms, checkOnly, annotation?.comment);
  const plan = naturalRootPlan(atoms);
  if (!plan) return false;
  return startDerivation(model, atoms, plan, checkOnly, annotation?.comment);
}

// Both conventions share the same aligned group. With a leading connector,
// only the current centered row becomes a group. Earlier rows stay independent.
function startDerivation(
  model: _Model,
  atoms: readonly Atom[],
  plan: NonNullable<ReturnType<typeof naturalRootPlan>>,
  checkOnly: boolean,
  comment?: readonly Atom[],
  board?: ArrayAtom,
  row = 0
): boolean {
  const root = model.root;
  const { logicals, right, activePrefix, initialCells } = plan;
  const returnCol = 1;
  const commentIndex = comment?.indexOf(model.at(model.position)) ?? -1;
  const commentCaret =
    commentIndex >= 0 && model.mode !== 'latex'
      ? {
          col: initialCells.length + 1,
          index: commentIndex + 1,
          mode: model.mode,
        }
      : undefined;
  const scope = board
    ? nativeArrayScope(board) + ':' + row
    : 'native:' + JSON.stringify([['body', 1]]);
  const state: ContinuationState = {
    scope,
    control: Control.complete,
    context: 'eligible',
    active: 1,
    caret: JSON.stringify(['body', atoms.length]),
    pending: null,
    axes: [
      { id: scope + ':root', scope, family: 'root', symbol: null },
      {
        id: scope + ':col:1',
        scope,
        family: prefixFamily(activePrefix.toJson()),
        symbol: prefixSymbol(activePrefix.toJson()),
      },
      ...[
        ...logicals.slice(1).map((a) => a.toJson()),
        ...(logicals.length && right ? [right.relation.toJson()] : []),
      ].map((prefix, i) => ({
        id: scope + ':col:' + (2 * i + 3),
        scope,
        family: prefixFamily(prefix),
        symbol: prefixSymbol(prefix),
      })),
    ],
  };
  const decision = acceptedDecision(state, { type: 'continue' });
  if (decision?.chosen !== 'continue' || decision.after.active !== 1)
    return false;
  if (checkOnly) return true;
  return runAlignmentEdit(
    model,
    () => {
      if (board) board.setCell(row, 0, []);
      else root.removeBranch('body');
      const repeated = repeatedOperator(activePrefix);
      const cells = comment
        ? [...initialCells, [], [...comment]]
        : initialCells;
      const array = makeEnvironment(
        'alignedat',
        [cells, cells.map((_, col) => (col === 1 ? [repeated] : []))],
        [],
        [null, String(cells.length / 2)]
      );
      if (board) board.setCell(row, 0, [array]);
      else root.body = [array];
      model.mode = 'math';
      model.position = model.offsetOf(repeated);
      array.generatedContinuation = {
        version: 1,
        row: 1,
        col: 1,
        phase: 'prefix',
        prefix: repeated.toJson(),
        returnCol,
        ...(commentCaret && { commentCaret }),
        returnAxisCol: 1,
        returnIndex: array.getCell(0, returnCol)!.length - 1,
        returnCell: Atom.serialize(array.getCell(0, returnCol)!, {
          defaultMode: 'math',
        }),
        lanePrefixes: continuationLanes(array, 0),
        inferredInitial: true,
      };
    },
    'insertLineBreak'
  );
}

/** Root layout uses native gathered rows (or authored one-column arrays).
 * Existing alignment groups stay nested, so their columns never absorb the
 * width of a new root proposition. This structure round-trips through LaTeX.
 */
function isRootBlock(model: _Model, array: ArrayAtom): boolean {
  return array.parent === model.root && array.isRootPropositionStack;
}
function rootMathRowEligible(parts: readonly Atom[]): boolean {
  if (
    isWholeRootExpression(parts, true) ||
    isMembership(parts) ||
    completeRelation(parts, true) ||
    isCompleteSystem(parts)
  )
    return true;
  if (naturalRootPlan(parts)?.logical) return true;
  return (
    parts.length === 1 &&
    parts[0] instanceof ArrayAtom &&
    parts[0].environmentName === 'alignedat' &&
    !parts[0].generatedContinuation &&
    hasCompleteOperand(parts) &&
    rootMathRowEligible(
      parts[0].rows[0]
        .slice(0, rootMathEnd(parts[0]))
        .flatMap((c) => c!.filter((a) => a.type !== 'first'))
    ) &&
    !!rootWitness(parts)
  );
}
function rootWitness(parts: readonly Atom[]): AtomJson | undefined {
  const atom = parts
    .flatMap((a) => [a, ...a.children])
    .find((a) => isContinuationPrefixJson(a.toJson()));
  return atom ? structuredClone(atom.toJson()) : undefined;
}
function rootBlockState(
  array: ArrayAtom,
  row: number,
  scope: string,
  pending?: GeneratedContinuation
): ContinuationState {
  return {
    scope,
    axes: [{ id: scope + ':root', scope, family: 'root', symbol: null }],
    active: 0,
    context: 'eligible',
    control: pending ? Control.suggested : Control.complete,
    caret: pending
      ? 'root:start'
      : JSON.stringify([row, 0, array.getCell(row, 0)!.length - 1]),
    pending: pending
      ? {
          id: 'pending:' + scope,
          origin: 'generated',
          text: '',
          operator: null,
          returnCaret: JSON.stringify([row - 1, 0, pending.returnIndex]),
          returnActive: 0,
        }
      : null,
  };
}
/** Comments may live on the centered row or on its source group. Compare
 * only the mathematical cells of that group, never serialized annotations.
 * Unrelated steps are guarded by native identity and content.
 */
export function preserveEmptyRootCommentContinuation(
  model: _Model
): (() => void) | undefined {
  const location = currentArrayCell(model);
  if (!location) return undefined;
  const [owner, editingRow] = location;
  const board = owner.parent instanceof ArrayAtom ? owner.parent : owner;
  if (!isRootBlock(model, board)) return undefined;
  const pending = board.generatedContinuation ?? board.continuationOrigin;
  if (!pending?.rootBlock || !pending.root) return undefined;
  const row = pending.row,
    root = model.root;
  const blank = () => {
    const cell = board.getCell(row, 0);
    return cell && (rootRowComment(board, cell)?.math ?? cell).length === 1;
  };
  if (!blank()) return undefined;
  const source = board.getCell(row - 1, 0);
  const group = source?.[pending.returnIndex];
  const nested = owner !== board;
  if (nested ? group !== owner : editingRow !== row) return undefined;
  if (
    nested &&
    Atom.serialize(source, { defaultMode: 'math' }) !== pending.returnCell
  )
    return undefined;
  const layout = () =>
    JSON.stringify([
      board.style,
      board.colFormat,
      board.rowGaps,
      board.rowCount,
    ]);
  const before = layout();
  const neighbors = board.rows.map(([cell]) =>
    cell!.map(
      (a) => [a, a === owner ? undefined : JSON.stringify(a.toJson())] as const
    )
  );
  const math = () => {
    if (!nested) return undefined;
    const end = rootMathEnd(owner);
    return JSON.stringify([
      owner.style,
      owner.rowGaps,
      owner.rows.map((cells) =>
        cells
          .slice(0, end)
          .map((c) =>
            (inlineRowComment(owner, c!)?.math ?? c!)
              .slice(1)
              .map((a) => a.toJson())
          )
      ),
    ]);
  };
  const original = math();
  return () => {
    if (
      model.root !== root ||
      board.parent !== root ||
      board.generatedContinuation ||
      !blank() ||
      layout() !== before ||
      math() !== original ||
      neighbors.some(
        (atoms, r) =>
          r !== row &&
          (board.getCell(r, 0)?.length !== atoms.length ||
            atoms.some(
              ([atom, value], i) =>
                board.getCell(r, 0)?.[i] !== atom ||
                (atom !== owner && JSON.stringify(atom.toJson()) !== value)
            ))
      )
    )
      return;
    board.generatedContinuation = nested
      ? {
          ...pending,
          returnCell: Atom.serialize(board.getCell(row - 1, 0), {
            defaultMode: 'math',
          }),
        }
      : pending;
  };
}

export function runAlignmentEdit(
  model: _Model,
  edit: () => void,
  inputType:
    | 'insertLineBreak'
    | 'insertText'
    | 'deleteContentBackward'
    | 'deleteContentForward'
    | 'deleteContent'
    | null = 'insertLineBreak',
  data?: string
): boolean {
  const event = {
    ...(inputType && { inputType }),
    ...(data === undefined ? {} : { data }),
  };
  if (!model.canApplyEdit(event)) return false;
  const restore = preserveEmptyRootCommentContinuation(model);
  const transaction = () => {
    edit();
    restore?.();
  };
  model.mathfield.runStructuralTransaction(transaction);
  model.contentDidChange(event);
  return true;
}

function editRootRow(
  model: _Model,
  operation: 'before' | 'after' | 'remove' | 'clear'
): boolean {
  const location = currentArrayCell(model);
  if (
    !location ||
    !isRootBlock(model, location[0]) ||
    (!model.selectionIsCollapsed &&
      !model.selectionIsPlaceholder &&
      (operation === 'clear' ||
        model.at(model.anchor).parent !== location[0])) ||
    model.mode !== 'math' ||
    !continuationSelectionEditable(model) ||
    model.atoms.some((a) => ['composition', 'latex'].includes(a.type ?? ''))
  )
    return false;
  const [array, row] = location;
  if (model.at(model.position).parent !== array) return false;
  if (operation === 'remove' && array.rowCount <= array.minRows) return false;
  if (
    (operation === 'before' || operation === 'after') &&
    array.rowCount >= array.maxRows
  )
    return false;
  if (operation === 'clear' && array.getCell(row, 0)!.length === 1)
    return false;
  if (
    model.selectionIsPlaceholder ||
    (array.isMultiline && operation !== 'clear')
  ) {
    if (operation === 'clear') return false;
    // Preserve native placeholder and multiline splitting behavior before
    // applying any whole-root policy. The same native history owns this edit.
    return runAlignmentEdit(
      model,
      () => {
        if (operation === 'after' && array.isMultiline) {
          if (!model.selectionIsCollapsed)
            model.deleteAtoms(range(model.selection));
          const [first, last] = cellSiblings(model);
          const after = model.extractAtoms([
            model.position,
            model.offsetOf(last),
          ]);
          const before = model.extractAtoms([
            model.offsetOf(first),
            model.position,
          ]);
          const [r, c] = first.parentBranch as [number, number];
          array.setCell(r, c, before);
          array.addRowAfter(r);
          array.setCell(r + 1, c, after);
          model.position = model.offsetOf(array.getCell(r + 1, c)![0]);
        } else if (operation === 'after') {
          array.addRowAfter(row);
          const cell = array.getCell(row + 1, 0)!;
          setStructuralPosition(model, model.offsetOf(cell[cell.length - 1]));
        } else if (operation === 'before') {
          array.addRowBefore(row);
          setStructuralPosition(
            model,
            model.offsetOf(array.getCell(row, 0)![0])
          );
        } else {
          array.removeRow(row);
          const cell = array.getCell(Math.max(0, row - 1), 0)!;
          setStructuralPosition(model, model.offsetOf(cell[cell.length - 1]));
        }
      },
      operation === 'remove' ? 'deleteContent' : 'insertText'
    );
  }

  return runAlignmentEdit(
    model,
    () => {
      const gaps = [...array.rowGaps];
      const target = operation === 'after' ? row + 1 : row;
      if (operation === 'remove') {
        array.removeRow(row);
        array.rowGaps = [...gaps.slice(0, row), ...gaps.slice(row + 1)];
      } else if (operation === 'clear') array.setCell(row, 0, []);
      else {
        if (operation === 'before') array.addRowBefore(row);
        else array.addRowAfter(row);
        array.setCell(target, 0, []);
        array.rowGaps = [
          ...gaps.slice(0, target),
          { dimension: 0 },
          ...gaps.slice(target),
        ];
      }
      model.position = model.offsetOf(
        array.getCell(Math.min(target, array.rowCount - 1), 0)![0]
      );
    },
    operation === 'remove' || operation === 'clear'
      ? 'deleteContent'
      : 'insertText'
  );
}
function continueRootBlock(
  model: _Model,
  array: ArrayAtom,
  row: number,
  checkOnly: boolean,
  target?: { row: number; col: number; index: number }
): boolean {
  const cell = array.getCell(row, 0)!;
  const cursor = model.at(model.position);
  const annotation = rootRowComment(array, cell);
  const parts = (annotation?.math ?? cell).slice(1);
  if (
    !target &&
    array.isCenteredPropositionStack &&
    parts.length <= 128 &&
    cursor === parts[parts.length - 1] &&
    (isLogicalConnector(parts[0]?.command) ||
      (row > 0 &&
        isContinuationPrefixJson(parts[0]?.toJson()) &&
        (parts.slice(1).some(isStructuredOperand) ||
          array.getCell(row - 1, 0)?.some(isStructuredOperand))))
  ) {
    const plan = naturalRootPlan(parts, { leadingConnector: true });
    if (plan) {
      return startDerivation(
        model,
        parts,
        plan,
        checkOnly,
        annotation?.comment,
        array,
        row
      );
    }
  }
  if (annotation?.math[annotation.math.length - 1] === cursor)
    return continueAnnotatedRoot(model, array, row, annotation.math, checkOnly);
  if (
    array.isCenteredPropositionStack &&
    cell.length === 1 &&
    cursor === cell[0]
  ) {
    if (array.rowCount >= array.maxRows) return false;
    if (checkOnly) return true;
    const memory = centeredBlankRun(array, row)?.memory;
    return runAlignmentEdit(model, () => {
      array.addRowAfter(row);
      array.setCell(row + 1, 0, []);
      model.position = model.offsetOf(array.getCell(row + 1, 0)![0]);
      if (memory) array.generatedContinuation = memory;
    });
  }
  if (
    array.generatedContinuation ||
    array.rowCount >= array.maxRows ||
    !rootMathRowEligible(cell.filter((a) => a.type !== 'first')) ||
    (!target && cursor !== cell[cell.length - 1] && cursor !== array)
  )
    return false;
  const prefix = rootWitness(cell);
  if (
    !prefix &&
    !isWholeRootExpression(
      cell.filter((a) => a.type !== 'first'),
      true
    )
  )
    return false;
  const scope = nativeArrayScope(array);
  const decision = acceptedDecision(rootBlockState(array, row, scope), {
    type: 'continue',
  });
  if (decision?.chosen !== 'continue' || decision.after.active !== 0)
    return false;
  if (checkOnly) return true;
  const returnOuter = !target && cursor === array;
  return runAlignmentEdit(model, () => {
    let returnTarget = target;
    const parts = cell.filter((a) => a.type !== 'first');
    if (
      prefix &&
      !array.isCenteredPropositionStack &&
      !(
        parts.length === 1 &&
        parts[0] instanceof ArrayAtom &&
        parts[0].environmentName === 'alignedat'
      )
    ) {
      array.setCell(row, 0, []);
      const group = makeEnvironment(
        'alignedat',
        [[parts, []]],
        [],
        [null, '1']
      );
      array.setCell(row, 0, [group]);
      returnTarget = returnOuter
        ? undefined
        : { row: 0, col: 0, index: group.getCell(0, 0)!.length - 1 };
    }
    const committedCell = array.getCell(row, 0)!;
    const oldGaps = Array.from(
      { length: Math.max(array.rowGaps.length, row + 1) },
      (_, i) => array.rowGaps[i] ?? { dimension: 0 }
    );
    array.addRowAfter(row);
    array.rowGaps = [
      ...oldGaps.slice(0, row + 1),
      { dimension: 0 },
      ...oldGaps.slice(row + 1),
    ];
    array.setCell(row + 1, 0, []);
    model.position = model.offsetOf(array.getCell(row + 1, 0)![0]);
    if (prefix) {
      array.generatedContinuation = {
        version: 1,
        row: row + 1,
        col: 0,
        root: true,
        rootBlock: true,
        phase: 'empty',
        prefix,
        returnCol: 0,
        returnAxisCol: 0,
        returnIndex: committedCell.length - 1,
        returnTarget,
        returnOuter: returnOuter ? true : undefined,
        lanePrefixes: [],
        returnCell: Atom.serialize(committedCell, { defaultMode: 'math' }),
      };
    }
  });
}
function canPromoteRootRow(
  model: _Model,
  array: ArrayAtom,
  row: number
): boolean {
  const parent = array.parent;
  const isolated =
    parent === model.root
      ? model.root.body!.filter((a) => a.type !== 'first').length === 1
      : parent instanceof ArrayAtom &&
        isRootBlock(model, parent) &&
        Array.isArray(array.parentBranch) &&
        array.parentBranch[1] === 0 &&
        parent.getCell(array.parentBranch[0], 0)!.length === 2;
  return (
    array.environmentName === 'alignedat' &&
    !array.generatedContinuation &&
    isolated &&
    row === array.rowCount - 1 &&
    model.at(model.position).parent === array &&
    model.at(model.position) ===
      array.getCell(row, 0)![array.getCell(row, 0)!.length - 1] &&
    array.rows[row]
      .slice(1, rootMathEnd(array))
      .every((c) => c!.length === 1) &&
    rootMathRowEligible(
      array.getCell(row, 0)!.filter((a) => a.type !== 'first')
    )
  );
}
function promoteRootRow(
  model: _Model,
  array: ArrayAtom,
  row: number,
  checkOnly: boolean
): boolean {
  const outer = array.parent instanceof ArrayAtom ? array.parent : undefined;
  if (outer && isRootBlock(model, outer) && row === 0) {
    const branch = array.parentBranch;
    if (!Array.isArray(branch) || outer.getCell(branch[0], 0)!.length !== 2)
      return false;
    return continueRootBlock(model, outer, branch[0], checkOnly, {
      row: 0,
      col: 0,
      index: array.getCell(0, 0)!.length - 1,
    });
  }
  const prefix = rootWitness(array.getCell(row, 0)!);
  if (!prefix) return false;
  const state = rootBlockState(array, row, nativeArrayScope(outer ?? array));
  if (acceptedDecision(state, { type: 'continue' })?.chosen !== 'continue')
    return false;
  if (checkOnly) return true;
  return runAlignmentEdit(model, () => {
    const previousOuterGaps = outer ? [...outer.rowGaps] : [];
    const boundaryGap = row > 0 ? array.rowGaps[row - 1] : undefined;
    const tailGaps = row > 0 ? array.rowGaps.slice(row) : [];
    let board = outer;
    let originRow = 0;
    let group: ArrayAtom = array;
    if (row > 0) {
      const cells = array.rows[row].map((c) =>
        c!.filter((a) => a.type !== 'first')
      );
      for (let col = 0; col < array.colCount; col++)
        array.setCell(row, col, []);
      array.removeRow(row);
      array.rowGaps = array.rowGaps.slice(0, row - 1);
      group = new ArrayAtom('alignedat', [cells], tailGaps, {
        columns: array.colFormat.map((c) => ({ ...c })),
        minColumns: array.minColumns,
        mathstyleName: array.mathstyleName,
        arraystretch: array.arraystretch,
        arraycolsep: array.arraycolsep,
        colSeparationType: array.colSeparationType,
        classes: [...array.classes],
      });
      // The group inherits the original array style. Reapplying it recursively
      // would overwrite explicitly styled descendants and invalidate their source.
      group.style = { ...array.style };
    }
    if (!board) {
      model.root.removeBranch('body');
      const groups = row > 0 ? [[[array]], [[group]], [[]]] : [[[group]], [[]]];
      board = new ArrayAtom('array', groups, [], {
        columns: [{ align: 'l' }],
        preserveRows: true,
      });
      model.root.body = [board];
      originRow = row > 0 ? 1 : 0;
      if (boundaryGap) board.rowGaps = [{ ...boundaryGap }];
    } else {
      const branch = array.parentBranch;
      if (!Array.isArray(branch)) throw Error('ROOT_GROUP_BRANCH');
      originRow = branch[0] + 1;
      board.addRowAfter(branch[0]);
      board.setCell(originRow, 0, [group]);
      board.addRowAfter(originRow);
      board.setCell(originRow + 1, 0, []);
      const p = branch[0],
        zero = { dimension: 0 };
      board.rowGaps = [
        ...previousOuterGaps.slice(0, p),
        boundaryGap ?? zero,
        previousOuterGaps[p] ?? zero,
        zero,
        ...previousOuterGaps.slice(p + 1),
      ];
    }
    const returnCell = board.getCell(originRow, 0)!;
    model.position = model.offsetOf(board.getCell(originRow + 1, 0)![0]);
    board.generatedContinuation = {
      version: 1,
      row: originRow + 1,
      col: 0,
      root: true,
      rootBlock: true,
      phase: 'empty',
      prefix,
      returnCol: 0,
      returnAxisCol: 0,
      returnIndex: returnCell.length - 1,
      returnTarget: { row: 0, col: 0, index: group.getCell(0, 0)!.length - 1 },
      lanePrefixes: [],
      returnCell: Atom.serialize(returnCell, { defaultMode: 'math' }),
    };
  });
}

/** Explicit navigation between existing same-row pairs. Native Tab and inner
 * placeholders retain their own policy; transient rows use their canonical path.
 */
export function moveAlignmentGroup(
  model: _Model,
  direction: 'next' | 'previous'
): boolean {
  if (
    !['next', 'previous'].includes(direction) ||
    model.mode !== 'math' ||
    !model.selectionIsCollapsed ||
    model.atoms.some((a) => ['composition', 'latex'].includes(a.type ?? ''))
  )
    return false;
  const location = currentArrayCell(model);
  if (!location) return false;
  const [array, row, col] = location;
  if (
    array.environmentName !== 'alignedat' ||
    array.generatedContinuation ||
    model.at(model.position).parent !== array
  )
    return false;
  const target = 2 * Math.floor(col / 2) + (direction === 'next' ? 2 : -2);
  if (target < 0 || target >= array.colCount) return false;
  const offset = model.offsetOf(array.getCell(row, target)![0]);
  if (!model.setSelection(offset, offset)) return false;
  model.mathfield.stopCoalescingUndo();
  return true;
}

function safeRowMath(cells: readonly Atom[]): boolean {
  return !(
    cells.some(
      (a) =>
        a.mode !== 'math' ||
        (a instanceof ArrayAtom &&
          a.environmentName === 'alignedat' &&
          rootMathEnd(a) < a.colCount)
    ) ||
    cells
      .flatMap((a) => [a, ...a.children])
      .some((a) =>
        ['placeholder', 'latex', 'latexgroup', 'composition', 'error'].includes(
          a.type ?? ''
        )
      )
  );
}

/** Resolve direct root boundaries only: never flatten an inner construct or
 * consume native placeholders/partial-command interaction.
 */
function rootMathSelection(model: _Model) {
  const location = currentArrayCell(model);
  if (
    !location ||
    !location[0].isCenteredPropositionStack ||
    model.mode !== 'math' ||
    !continuationSelectionEditable(model) ||
    model.selection.ranges.length !== 1 ||
    model.selectionIsPlaceholder
  )
    return undefined;
  const board = location[0],
    [start, end] = range(model.selection),
    a = model.at(start),
    b = model.at(end);
  if (
    a.parent !== board ||
    b.parent !== board ||
    !isCellBranch(a.parentBranch) ||
    !isCellBranch(b.parentBranch)
  )
    return undefined;
  const firstRow = a.parentBranch[0],
    lastRow = b.parentBranch[0];
  if (firstRow > lastRow) return undefined;
  const mathCell = (row: number) => {
    const cell = board.getCell(row, 0)!;
    return rootRowComment(board, cell)?.math ?? cell;
  };
  if (!mathCell(firstRow).includes(a) || !mathCell(lastRow).includes(b))
    return undefined;
  const cells = board.rows
    .slice(firstRow, lastRow + 1)
    .flatMap((_r, i) => mathCell(firstRow + i));
  if (!safeRowMath(cells)) return undefined;
  return {
    board,
    firstRow,
    lastRow,
    first: board.getCell(firstRow, 0)!.indexOf(a),
    last: board.getCell(lastRow, 0)!.indexOf(b),
  };
}

/** Retain the two surviving fragments, moving actual native atoms. */
function spliceMathRows(
  model: _Model,
  selected: NonNullable<ReturnType<typeof rootMathSelection>> & {
    col?: number;
  },
  split: boolean,
  forward = false
): boolean {
  const { board, firstRow, lastRow, first, last, col = 0 } = selected,
    left = board.getCell(firstRow, col)!.slice(1, first + 1),
    lastCell = board.getCell(lastRow, col)!,
    right = (rootRowComment(board, lastCell)?.math ?? lastCell).slice(last + 1);
  const repeated = split && col > 0 ? repeatedOperator(left[0]) : undefined;
  const comments: Atom[] = [];
  for (let r = firstRow; r <= lastRow; r++) {
    const comment = rootRowComment(board, board.getCell(r, 0)!);
    if (!comment) continue;
    if (
      comments.length &&
      comments.some((a) => a.mode === 'text' && a.value) &&
      comment.comment.some((a) => a.mode === 'text' && a.value)
    )
      comments.push(new TextAtom('', ' ', { ...comment.comment[1].style }));
    comments.push(...comment.comment.slice(comments.length ? 1 : 0));
  }
  // Joining retains all authored annotations, including imported text beyond
  // the input-size bound. That bound governs new literal input, never truncation.
  return runAlignmentEdit(
    model,
    () => {
      const gaps = [...board.rowGaps];
      for (let r = lastRow; r > firstRow; r--) board.removeRow(r);
      board.setCell(firstRow, col, [
        ...left,
        ...(split ? [] : right),
        ...comments,
      ]);
      if (split) {
        board.addRowAfter(firstRow);
        board.setCell(
          firstRow + 1,
          col,
          repeated ? [repeated, ...right] : right
        );
      }
      board.rowGaps = [
        ...gaps.slice(0, firstRow),
        ...(split ? [{ dimension: 0 }] : []),
        ...gaps.slice(lastRow),
      ];
      model.position = model.offsetOf(
        split
          ? (repeated ?? board.getCell(firstRow + 1, col)![0])
          : (left[left.length - 1] ?? board.getCell(firstRow, col)![0])
      );
    },
    split
      ? 'insertLineBreak'
      : forward
        ? 'deleteContentForward'
        : 'deleteContent'
  );
}

/** Selection inside one final math lane. The native range can span rows,
 * but not an independent annotation or an inner branch. */
function editSelectedLane(
  model: _Model,
  split: boolean,
  checkOnly: boolean,
  forward = false
): boolean {
  if (
    model.selectionIsCollapsed ||
    model.selection.ranges.length !== 1 ||
    model.selectionIsPlaceholder ||
    model.mode !== 'math' ||
    !continuationSelectionEditable(model)
  )
    return false;
  const [start, end] = range(model.selection),
    a = model.at(start),
    b = model.at(end);
  const board = a.parent;
  if (
    !(board instanceof ArrayAtom) ||
    board.environmentName !== 'alignedat' ||
    board.generatedContinuation ||
    b.parent !== board ||
    !isCellBranch(a.parentBranch) ||
    !isCellBranch(b.parentBranch)
  )
    return false;
  const [firstRow, col] = a.parentBranch,
    [lastRow, lastCol] = b.parentBranch;
  if (
    lastRow < firstRow ||
    col !== lastCol ||
    col !== board.colCount - 1 ||
    (!split && firstRow === lastRow) ||
    (split && board.rowCount - (lastRow - firstRow) >= board.maxRows)
  )
    return false;
  const cell = board.getCell(firstRow, col)!,
    first = cell.indexOf(a),
    last = board.getCell(lastRow, col)!.indexOf(b);
  if (
    first < 1 ||
    last < 0 ||
    !isContinuationPrefixJson(cell[1].toJson()) ||
    !safeRowMath(
      board.rows
        .slice(firstRow, lastRow + 1)
        .flatMap((r) => r.flatMap((c) => c!))
    )
  )
    return false;
  return (
    checkOnly ||
    spliceMathRows(
      model,
      { board, firstRow, lastRow, first, last, col },
      split,
      forward
    )
  );
}

/** Root Enter deletes the selected range first, then splits at that boundary. */
function splitRootMathRow(model: _Model, checkOnly: boolean): boolean {
  const selected = rootMathSelection(model);
  if (!selected) return false;
  const { board, firstRow, lastRow, first, last } = selected;
  if (
    board.rowCount - (lastRow - firstRow) >= board.maxRows ||
    (firstRow === lastRow &&
      first === last &&
      last ===
        (
          rootRowComment(board, board.getCell(lastRow, 0)!)?.math ??
          board.getCell(lastRow, 0)!
        ).length -
          1) ||
    !board.rows
      .slice(firstRow, lastRow + 1)
      .every((r) =>
        rootMathRowEligible(
          (rootRowComment(board, r[0]!)?.math ?? r[0]!).slice(1)
        )
      )
  )
    return false;
  return checkOnly || spliceMathRows(model, selected, true);
}

/** Join a selected range or a collapsed boundary. Both deletion directions
 * must protect the same equations before reaching the native splice. */
function joinRootMathRows(
  model: _Model,
  checkOnly: boolean,
  forward = false
): boolean {
  const selected = rootMathSelection(model);
  if (!selected) return false;
  const { board, firstRow, lastRow, first } = selected;
  if (!model.selectionIsCollapsed) {
    return (
      firstRow !== lastRow &&
      (checkOnly || spliceMathRows(model, selected, false))
    );
  }

  const row = forward ? firstRow + 1 : firstRow;
  if (row < 1 || row >= board.rowCount || (!forward && first !== 0))
    return false;
  const previousCell = board.getCell(row - 1, 0)!;
  const currentCell = board.getCell(row, 0)!;
  if (!forward && currentCell.length < 2) return false;
  const previous = rootRowComment(board, previousCell)?.math ?? previousCell;
  const current = rootRowComment(board, currentCell)?.math ?? currentCell;
  if (!safeRowMath(forward ? current : previous)) return false;
  if (hasIndependentRelation(previous) && hasIndependentRelation(current))
    return checkOnly;
  return (
    checkOnly ||
    spliceMathRows(
      model,
      {
        board,
        firstRow: row - 1,
        lastRow: row,
        first: previous.length - 1,
        last: 0,
      },
      false,
      forward
    )
  );
}

/** First split of unstructured input uses only the same admitted native
 * whole-term / final-relation / ordered-logical roles as end continuation.
 */
function splitNaturalRoot(model: _Model, checkOnly: boolean): boolean {
  if (
    model.mode !== 'math' ||
    !continuationSelectionEditable(model) ||
    model.selection.ranges.length !== 1 ||
    model.selectionIsPlaceholder
  )
    return false;
  const root = model.root,
    annotation = rawRootComment(root),
    body = annotation?.math ?? root.body ?? [],
    parts = body.filter((a) => a.type !== 'first'),
    [start, end] = range(model.selection),
    a = model.at(start),
    b = model.at(end),
    first = body.indexOf(a),
    last = body.indexOf(b);
  if (
    a.parent !== root ||
    b.parent !== root ||
    first < 0 ||
    last < first ||
    parts.length > 128 ||
    (first === last && last === body.length - 1) ||
    parts.some((a) => a.mode !== 'math')
  )
    return false;
  const whole = isWholeRootExpression(parts),
    plan = naturalRootPlan(parts),
    prefix = plan?.activePrefix;
  if (!whole && !plan) return false;
  const prefixIndex = prefix ? body.indexOf(prefix) : -1;
  // Before the known active symbol, do not invent a duplicate prefix or guess
  // a different hierarchy for the selected content.
  if (
    !whole &&
    (first < prefixIndex || !isContinuationPrefixJson(prefix!.toJson()))
  )
    return false;
  if (checkOnly) return true;
  const left = body.slice(1, first + 1),
    suffix = body.slice(last + 1);
  return runAlignmentEdit(model, () => {
    root.removeBranch('body');
    if (whole) {
      const board = makeEnvironment(
        'gathered',
        [[[...left, ...(annotation?.comment ?? [])]], [suffix]],
        []
      );
      root.body = [board];
      model.position = model.offsetOf(board.getCell(1, 0)![0]);
      return;
    }
    const repeated = repeatedOperator(prefix!),
      initial = [
        body.slice(1, prefixIndex),
        body.slice(prefixIndex, first + 1),
      ],
      cells = annotation ? [...initial, [], annotation.comment] : initial,
      board = makeEnvironment(
        'alignedat',
        [
          cells,
          cells.map((_, col) => (col === 1 ? [repeated, ...suffix] : [])),
        ],
        [],
        [null, String(cells.length / 2)]
      );
    root.body = [board];
    model.position = model.offsetOf(repeated);
    if (!suffix.length) {
      board.generatedContinuation = {
        version: 1,
        row: 1,
        col: 1,
        phase: 'prefix',
        prefix: repeated.toJson(),
        returnCol: 1,
        returnAxisCol: 1,
        returnIndex: board.getCell(0, 1)!.length - 1,
        returnCell: Atom.serialize(board.getCell(0, 1)!, {
          defaultMode: 'math',
        }),
        lanePrefixes: continuationLanes(board, 0),
        inferredInitial: true,
      };
    }
  });
}

// The first operator has two equivalent caret stops when MathLive has
// already split the expression into alignment cells. Move the entire group
// so later axes, gaps and comments stay attached to their original rows.
// Only undefined permits a different edit. A rejected transaction is final.
function editFirstOperatorBreak(
  model: _Model,
  join: boolean,
  checkOnly: boolean
): boolean | undefined {
  const root = model.root;
  const cursor = model.at(model.position);
  if (
    !model.selectionIsCollapsed ||
    model.mode !== 'math' ||
    !continuationSelectionEditable(model) ||
    model.mathfield.hasEditablePrompts ||
    (join && cursor.type !== 'first')
  )
    return undefined;

  const body = root.body ?? [];
  const first = body[1];
  const board =
    first instanceof ArrayAtom &&
    first.environmentName === 'gathered' &&
    body.length === 2
      ? first
      : undefined;
  if (
    join &&
    (!board ||
      board.rowCount !== 2 ||
      board.colCount !== 1 ||
      board.superscript ||
      board.subscript ||
      board.rowLines.length ||
      board.rowGaps.some((gap) => gap?.dimension))
  )
    return undefined;
  const line = join ? board!.getCell(1, 0)! : body;
  const group =
    line[1] instanceof ArrayAtom &&
    line[1].environmentName === 'alignedat' &&
    line.length === 2
      ? line[1]
      : undefined;
  const previous = join ? board!.getCell(0, 0)!.slice(1) : [];
  let left: readonly Atom[];
  let right: readonly Atom[];
  if (group) {
    // When the leading proposition occupies complete alignment pairs, keep
    // them as a one-row group. The LaTeX itself carries the pair boundaries.
    const head = previous[0];
    const logicalCol = group.rows[0].findIndex(
      (c, i) => i % 2 === 1 && isLogicalConnector(c?.[1]?.command)
    );
    if (!join && logicalCol > 1) {
      const pairs = (logicalCol - 1) / 2;
      const cells = group.rows[0]
        .slice(0, logicalCol - 1)
        .map((c) => c!.slice(1));
      const lhs = cells.flat();
      const sign = group.getCell(0, logicalCol)!;
      if (
        !lhs.length ||
        !rootMathRowEligible(lhs) ||
        group.getCell(0, logicalCol - 1)!.length !== 1 ||
        (cursor !== sign[0] &&
          cursor !== lhs[lhs.length - 1] &&
          cursor !== group.getCell(0, logicalCol - 1)![0]) ||
        lastRowMathAtom(group, 0) === sign[1] ||
        group.rows
          .slice(1)
          .some((row) =>
            row.slice(0, logicalCol).some((c) => c!.length !== 1)
          ) ||
        group.generatedContinuation ||
        group.superscript ||
        group.subscript
      )
        return undefined;
      if (checkOnly) return true;
      return runAlignmentEdit(model, () => {
        root.removeBranch('body');
        for (let i = 0; i < pairs; i++) group.removeColumnPair(0);
        const initial = makeEnvironment(
          'alignedat',
          [cells],
          [],
          [null, String(pairs)]
        );
        initial.style = { ...group.style };
        root.body = [makeEnvironment('gathered', [[[initial]], [[group]]], [])];
        model.position = model.offsetOf(sign[0]);
      });
    }
    if (
      join &&
      previous.length === 1 &&
      head instanceof ArrayAtom &&
      head.environmentName === 'alignedat' &&
      logicalCol === 1
    ) {
      const cells = head.rows[0].map((c) => c!.slice(1));
      const lhs = cells.flat();
      if (
        head.rowCount !== 1 ||
        head.colCount + group.colCount > 8 ||
        head.superscript ||
        head.subscript ||
        head.rowLines.length ||
        JSON.stringify(head.style) !== JSON.stringify(group.style) ||
        !lhs.length ||
        !rootMathRowEligible(lhs) ||
        group.rows.some((row) => row[0]!.length !== 1) ||
        (cursor !== group.getCell(0, 1)![0] && cursor !== line[0])
      )
        return undefined;
      if (checkOnly) return true;
      return runAlignmentEdit(
        model,
        () => {
          root.removeBranch('body');
          for (let i = 0; i < head.colCount; i += 2) group.insertColumnPair(0);
          cells.forEach((cell, i) => {
            head.setCell(0, i, []);
            group.setCell(0, i, cell);
          });
          root.body = [group];
          model.position = model.offsetOf(lhs[lhs.length - 1]);
        },
        'deleteContentBackward'
      );
    }
    const lhs = group.getCell(0, 0)!;
    const rhs = group.getCell(0, 1);
    if (
      !rhs ||
      // An imported alignment can put the operand in the next pair.
      // A comment alone never completes the operator.
      (rhs.length === 2 && lastRowMathAtom(group, 0) === rhs[1]) ||
      !isContinuationPrefixJson(rhs[1]?.toJson()) ||
      (join && lhs.length !== 1) ||
      (cursor !== lhs[lhs.length - 1] &&
        cursor !== rhs[0] &&
        !(join && cursor === line[0])) ||
      group.rows.slice(1).some((row) => row[0]!.length !== 1)
    )
      return undefined;
    left = join ? previous : lhs.slice(1);
    right = [group];
  } else {
    if (cursor.parent !== (join ? board : root) || (join && cursor !== line[0]))
      return undefined;
    if (!isContinuationPrefixJson(cursor.rightSibling?.toJson()))
      return undefined;
    // Only the math determines the axis. Keep the entire annotation,
    // including any inline math, with the right-hand expression.
    const tail = literalCommentTail(line);
    const parts = [...previous, ...(tail?.math ?? line).slice(1)];
    if (parts.length > 128) return undefined;
    const plan = naturalRootPlan(parts);
    // A single unaligned scalar relation keeps its native split behavior.
    if (!plan || (!plan.logical && !parts.some(isStructuredOperand)))
      return undefined;
    [left, right] = plan.initialCells;
    if (right.length < 2) return undefined;
    if (tail) right = [...right, ...tail.comment];
    if (
      join ? left.length !== previous.length : cursor !== left[left.length - 1]
    )
      return undefined;
  }
  if (
    !left.length ||
    !rootMathRowEligible(left) ||
    model.atoms.some((a) =>
      ['composition', 'latex', 'latexgroup'].includes(a.type ?? '')
    )
  )
    return undefined;
  if (checkOnly) return true;
  return runAlignmentEdit(
    model,
    () => {
      root.removeBranch('body');
      if (group) group.setCell(0, 0, join ? left : []);
      if (join) {
        root.body = group ? [group] : [...left, ...right];
        model.position = model.offsetOf(left[left.length - 1]);
      } else {
        const stack = makeEnvironment('gathered', [[left], [right]], []);
        root.body = [stack];
        model.position = model.offsetOf(
          group ? group.getCell(0, 1)![0] : stack.getCell(1, 0)![0]
        );
      }
    },
    join ? 'deleteContentBackward' : 'insertLineBreak'
  );
}

/** Split at a direct native cell boundary. The owner chose to retain the final
 * text-comment pair on the original row; subsequent mathematical cells move.
 */
export function splitAlignedRow(model: _Model): boolean {
  return splitRow(model);
}
export function canSplitAlignedRow(model: _Model): boolean {
  return allowsRowKeys(model) && splitRow(model, true);
}
function splitRow(model: _Model, checkOnly = false): boolean {
  const firstBreak = editFirstOperatorBreak(model, false, checkOnly);
  if (firstBreak !== undefined) return firstBreak;
  for (const split of [splitNaturalRoot, splitRootMathRow])
    if (split(model, true)) return checkOnly || split(model, false);
  if (!model.selectionIsCollapsed)
    return editSelectedLane(model, true, checkOnly);
  if (
    model.mode !== 'math' ||
    !continuationSelectionEditable(model) ||
    !model.selectionIsCollapsed ||
    model.atoms.some((a) => ['composition', 'latex'].includes(a.type ?? ''))
  )
    return false;
  const location = currentArrayCell(model);
  if (!location) return false;
  const [array, row, col] = location,
    actualCell = array.getCell(row, col)!,
    tail = inlineRowComment(array, actualCell),
    cell = tail?.math ?? actualCell;
  const cursor = model.at(model.position),
    at = cell.indexOf(cursor);
  if (
    array.environmentName !== 'alignedat' ||
    array.generatedContinuation ||
    array.rowCount >= array.maxRows ||
    col % 2 !== 1 ||
    cursor.parent !== array ||
    at < 1 ||
    at >= cell.length - 1 ||
    !isContinuationPrefixJson(cell[1]?.toJson())
  )
    return false;
  // Recognize only the existing dedicated final text group. Mixed ownership
  // abstains instead of guessing which mathematical cells are annotations.
  const last = array.colCount - 1;
  const inlineLayout = array.rows.some((cells) =>
    inlineRowComment(array, cells[last]!)
  );
  const hasComment =
    !inlineLayout &&
    array.rows.some((cells) => cells[last]!.some((a) => a.mode === 'text'));
  const mathEnd = hasComment ? last - 1 : array.colCount;
  if (col >= mathEnd) return false;
  if (
    hasComment &&
    array.rows.some(
      (cells) =>
        cells[last - 1]!.length !== 1 || !isRowCommentCell(cells[last]!)
    )
  )
    return false;
  const trailing = inlineRowComment(array, array.getCell(row, last)!);
  const moved = array.rows[row]
    .slice(col + 1, mathEnd)
    .map((c) => (inlineRowComment(array, c!)?.math ?? c!).slice(1));
  const suffix = cell.slice(at + 1);
  if ([...suffix, ...moved.flat()].some((a) => a.mode !== 'math')) return false;
  if (checkOnly) return true;
  const prefix = fromJson(structuredClone(cell[1].toJson()));
  return runAlignmentEdit(
    model,
    () => {
      array.addRowAfter(row);
      array.setCell(row, col, [
        ...cell.slice(1, at + 1),
        ...(tail?.comment ?? []),
      ]);
      array.setCell(row + 1, col, [prefix, ...suffix]);
      for (let i = 0; i < moved.length; i++) {
        array.setCell(
          row,
          col + 1 + i,
          col + 1 + i === last ? (trailing?.comment ?? []) : []
        );
        array.setCell(row + 1, col + 1 + i, moved[i]);
      }
      model.position = model.offsetOf(prefix);
    },
    'insertLineBreak'
  );
}

/** Exit only the current wholly empty generated row. Existing mathematical
 * rows remain a native nested alignment group; the root array centers whole
 * propositions without adding an alignment cell or a mathematical placeholder.
 */
export function centerAlignedContinuation(model: _Model): boolean {
  return centerGeneratedRow(model);
}
export function canCenterAlignedContinuation(model: _Model): boolean {
  return centerGeneratedRow(model, true);
}

/** Enter moves one level. The outermost level is a centered proposition. */
export function canAscendContinuation(model: _Model): boolean {
  const position = generatedRowPosition(model);
  if (position?.pending.phase !== 'prefix') return false;
  const { array, row, col, pending } = position;
  const lanes = pending.lanePrefixes ?? continuationLanes(array, row - 1);
  return (
    !!lanes?.some((lane) => lane.col < col) &&
    canMoveAlignedContinuation(model, 'parent')
  );
}

function centerGeneratedRow(model: _Model, checkOnly = false): boolean {
  const position = generatedRowPosition(model);
  if (!position || position.pending.root) return false;
  const { array, row, col, pending, returnCol } = position;
  const outer = array.parent;
  const branch = array.parentBranch;
  if (
    outer === model.root
      ? model.root.body!.filter((a) => a.type !== 'first').length !== 1
      : !(outer instanceof ArrayAtom) ||
        !Array.isArray(branch) ||
        branch[1] !== 0 ||
        outer.getCell(branch[0], 0)!.length !== 2
  )
    return false;
  const hasFollowing = row < array.rowCount - 1;
  if (
    !(
      outer === model.root ||
      (outer instanceof ArrayAtom && outer.isCenteredPropositionStack)
    ) ||
    (hasFollowing &&
      (array.leftDelim || array.rightDelim || array.minRows !== 1)) ||
    (outer instanceof ArrayAtom &&
      outer.rowCount + (hasFollowing ? 2 : 1) > outer.maxRows)
  )
    return false;
  const state = continuationState(
    model,
    array,
    row,
    col,
    pending.prefix,
    pending
  );
  if (
    !state ||
    acceptedDecision(state, { type: 'center' })?.chosen !==
      'center-empty-generated-row'
  )
    return false;
  if (checkOnly) return true;
  return runAlignmentEdit(model, () => {
    const branch = array.parentBranch;
    const target = { row: row - 1, col: returnCol, index: pending.returnIndex };
    // Move actual later cells into their own scope. Reparent only after native
    // removal has detached them, so no child keeps a stale cell branch.
    const following = array.rows
      .slice(row + 1)
      .map((cells) => cells.map((cell) => cell!.slice(1)));
    const beforeGap = array.rowGaps[row - 1] ?? { dimension: 0 };
    const afterGap = array.rowGaps[row] ?? { dimension: 0 };
    const followingGaps = array.rowGaps.slice(row + 1);
    const annotationCol = commentPair(array);
    if (
      following.length &&
      annotationCol !== undefined &&
      !following.some((cells) =>
        cells[annotationCol].some((a) => a.mode === 'text')
      )
    ) {
      // A column role formerly witnessed by another row needs its own empty
      // native text witness after splitting scopes, including after LaTeX import.
      const empty = following[0][annotationCol];
      if (!empty.length)
        empty.push(new SpacingAtom({ command: '\\qquad', mode: 'math' }));
      empty.push(new TextAtom('', '', {}));
    }
    // Only the first moved row crosses the new root boundary. Later local
    // return witnesses still refer to the same actual predecessor cells.
    const rebase = (origin: GeneratedContinuation | undefined) =>
      origin && origin.row > row + 1
        ? { ...origin, row: origin.row - row - 1 }
        : undefined;
    const suffixPending = rebase(array.generatedContinuation),
      suffixOrigin = rebase(array.continuationOrigin),
      suffixOrigins: GeneratedContinuation[] = [];
    for (let r = row + 2; r < array.rowCount; r++) {
      for (let c = 1; c < array.colCount; c += 2) {
        const origin = rebase(array.rowContinuationOrigin(r, c));
        if (origin) suffixOrigins.push(origin);
      }
    }
    for (let r = array.rowCount - 1; r >= row; r--) array.removeRow(r);
    array.rowGaps = array.rowGaps.slice(0, Math.max(0, row - 1));
    const suffix = hasFollowing
      ? new ArrayAtom(array.environmentName, following, followingGaps, {
          columns: [...array.colFormat],
          minColumns: array.minColumns,
          minRows: array.minRows,
          maxRows: array.maxRows,
          arraystretch: array.arraystretch,
          arraycolsep: array.arraycolsep,
          colSeparationType: array.colSeparationType,
          mathstyleName: array.mathstyleName,
          classes: [...array.classes],
          generatedContinuation: suffixPending,
          continuationOrigin: suffixOrigin,
          continuationOrigins: suffixOrigins,
          preserveRows: true,
        })
      : undefined;
    if (suffix) suffix.style = { ...array.style };
    let board: ArrayAtom;
    let blankRow: number;
    if (outer === model.root) {
      model.root.removeBranch('body');
      board = makeEnvironment(
        'gathered',
        suffix ? [[[array]], [[]], [[suffix]]] : [[[array]], [[]]],
        suffix ? [beforeGap, afterGap] : []
      );
      model.root.body = [board];
      blankRow = 1;
    } else {
      board = outer as ArrayAtom;
      if (!Array.isArray(branch)) throw Error('CENTER_ROOT_BRANCH');
      blankRow = branch[0] + 1;
      const gaps = [...board.rowGaps];
      board.addRowAfter(branch[0]);
      board.setCell(blankRow, 0, []);
      if (suffix) {
        board.addRowAfter(blankRow);
        board.setCell(blankRow + 1, 0, [suffix]);
        board.rowGaps = [
          ...gaps.slice(0, branch[0]),
          beforeGap,
          afterGap,
          ...gaps.slice(branch[0]),
        ];
      } else {
        board.rowGaps = [
          ...gaps.slice(0, blankRow),
          { dimension: 0 },
          ...gaps.slice(blankRow),
        ];
      }
    }
    model.position = model.offsetOf(board.getCell(blankRow, 0)![0]);
    board.generatedContinuation = {
      version: 1,
      row: blankRow,
      col: 0,
      root: true,
      rootBlock: true,
      phase: 'empty',
      prefix: structuredClone(
        pending.lanePrefixes?.[0]?.prefix ?? pending.prefix
      ),
      returnCol: 0,
      returnAxisCol: 0,
      returnIndex: 1,
      returnTarget: target,
      lanePrefixes: [],
      rootLanePrefixes: (
        pending.lanePrefixes ?? continuationLanes(array, row - 1)
      )?.map((lane) => ({
        ...lane,
        prefix: structuredClone(
          lane.col === col ? pending.prefix : lane.prefix
        ),
      })),
      returnCell: Atom.serialize(board.getCell(blankRow - 1, 0)!, {
        defaultMode: 'math',
      }),
    };
  });
}

/** A single exhausted mathematical pair can return to its actual root math.
 * The only extra pair admitted here is an explicit literal annotation; unknown
 * slots, style contexts and authored nonzero gaps are not discarded.
 */
function collapseLastMathBoundary(model: _Model, checkOnly: boolean): boolean {
  const location = currentArrayCell(model);
  if (
    !location ||
    model.mode !== 'math' ||
    !model.selectionIsCollapsed ||
    !continuationSelectionEditable(model)
  )
    return false;
  const [array, row, col] = location,
    outer = array.parent,
    branch = array.parentBranch;
  const math = array.getCell(0, 0)!.slice(1);
  const standalone =
    outer === model.root &&
    model.root.body!.filter((a) => a.type !== 'first').length === 1;
  const nested =
    outer instanceof ArrayAtom &&
    outer.isCenteredPropositionStack &&
    isCellBranch(branch) &&
    branch[1] === 0 &&
    outer.getCell(branch[0], 0)!.length === 2;
  const annotation =
    array.colCount === 4 && commentPair(array) === 3
      ? literalCommentTail(array.getCell(0, 3)!)
      : undefined;
  if (
    array.environmentName !== 'alignedat' ||
    array.rowCount !== 1 ||
    row !== 0 ||
    col !== 1 ||
    model.at(model.position) !== array.getCell(0, 1)![0] ||
    array.getCell(0, 1)!.length !== 1 ||
    (!standalone && !nested) ||
    (array.colCount === 2
      ? !standalone || (math.length > 0 && !isWholeRootExpression(math))
      : array.colCount !== 4 || annotation?.math.length !== 1) ||
    Object.keys(array.style).length ||
    array.mathstyleName ||
    array.rowGaps.some((gap) => gap.dimension !== 0) ||
    model.atoms.some((a) =>
      ['composition', 'latex', 'latexgroup', 'placeholder', 'error'].includes(
        a.type ?? ''
      )
    )
  )
    return false;
  if (math.some((a) => a.mode !== 'math')) return false;
  if (checkOnly) return true;
  return runAlignmentEdit(
    model,
    () => {
      const contents = [...math, ...(annotation?.comment ?? [])];
      let target: readonly Atom[];
      if (standalone) {
        model.root.removeBranch('body');
        model.root.body = contents;
        target = model.root.body!;
      } else {
        if (!(outer instanceof ArrayAtom) || !isCellBranch(branch))
          throw Error('ROOT_BOUNDARY_SCOPE_CHANGED');
        array.setCell(0, 0, []);
        outer.setCell(branch[0], 0, contents);
        target = outer.getCell(branch[0], 0)!;
      }
      model.position = model.offsetOf(math[math.length - 1] ?? target[0]);
    },
    'deleteContent'
  );
}

/** Two-stage deletion is available only for an untouched native generated row. */
export function backspaceAlignedRow(model: _Model): boolean {
  return editGeneratedRow(model);
}

/** Replace a compatible prefix only in an untouched generated continuation. */
export function replaceAlignedPrefix(model: _Model, relation: string): boolean {
  if (typeof relation !== 'string' || !isContinuationCommand(relation))
    return false;
  return editGeneratedRow(model, relation);
}

// undefined delegates to native insertion. A false result consumes an
// incompatible or vetoed replacement without appending a second operator.
export function insertContinuationOperator(
  model: _Model,
  input: string
): boolean | undefined {
  if (
    !model.mathfield.options?.experimentalRowContinuation ||
    model.mode !== 'math'
  )
    return undefined;
  const command =
    input.length === 1 && input.charCodeAt(0) > 127
      ? charToLatex('math', input.codePointAt(0))
      : input;
  if (!isContinuationCommand(command)) return undefined;
  const position = generatedRowPosition(model, 'edit-prefix');
  if (!position || position.pending.root) return undefined;
  if (position.pending.phase === 'prefix') {
    // An identical keystroke can still begin a longer shortcut, e.g. > then =.
    if (prefixSymbol(position.pending.prefix) === command) return true;
    if (prefixFamily(position.pending.prefix) !== prefixFamily({ command })) {
      model.announce('plonk');
      return false;
    }
  }
  return editGeneratedRow(model, command);
}

export function canBackspaceAlignedRow(model: _Model): boolean {
  return editGeneratedRow(model, undefined, true);
}

function generatedRowPosition(
  model: _Model,
  action: 'empty' | 'descend' | 'edit-prefix' = 'empty'
) {
  const location = currentArrayCell(model);
  if (!location) return undefined;
  if (
    model.mode !== 'math' ||
    !continuationSelectionEditable(model) ||
    !model.selectionIsCollapsed ||
    model.atoms.some((a) => ['composition', 'latex'].includes(a.type ?? ''))
  )
    return undefined;
  const [array, row, col] = location,
    currentOrigin = array.continuationOrigin,
    origin =
      currentOrigin?.row === row && currentOrigin.col === col
        ? currentOrigin
        : array.rowContinuationOrigin(row, col),
    currentPending = array.generatedContinuation;
  let pending =
    currentPending?.row === row && currentPending.col === col
      ? currentPending
      : undefined;
  // Written Tab is deliberately limited to the exact generated connector
  // and a complete direct operand. An assertion already owns its relation.
  const currentCell = array.getCell(row, col)!;
  const operand =
    action === 'descend' &&
    !pending &&
    origin?.phase === 'prefix' &&
    isLogicalConnector(origin.prefix.command) &&
    currentCell.length > 2 &&
    JSON.stringify(currentCell[1].toJson()) === JSON.stringify(origin.prefix) &&
    isWholeRootExpression(currentCell.slice(2)) &&
    !structuredTerm(currentCell.slice(2))
      ? currentCell.slice(2)
      : undefined;
  if (operand) pending = origin;
  if (!pending && origin && origin.row === row && origin.col === col) {
    const current = array.getCell(row, col)!;
    if (current.length === 1) pending = { ...origin, phase: 'empty' };
    else if (
      current.length === 2 &&
      JSON.stringify(current[1].toJson()) === JSON.stringify(origin.prefix)
    )
      pending = { ...origin, phase: 'prefix' };
    if (pending) {
      const recovered = continuationState(
        model,
        array,
        row,
        col,
        pending.prefix,
        pending
      );
      if (!recovered?.pending) return undefined;
      const written = {
        ...recovered,
        control: Control.written,
        pending: { ...recovered.pending, text: 'native-edit' },
      };
      const observed = acceptedDecision(written, {
        type: 'observe-empty',
        empty: {
          scope: written.scope,
          axis: written.axes[written.active].id,
          caret: written.caret,
          text: '',
          operator: written.pending.operator,
        },
      });
      if (
        !['recover-empty-prefix', 'recover-empty-without-prefix'].includes(
          observed?.chosen ?? ''
        )
      )
        return undefined;
    }
  }
  if (pending?.row !== row || pending.col !== col || row < 1) return undefined;
  const cell = array.getCell(row, col)!;
  const returnCol = pending.returnCol ?? col;
  const previous = array.getCell(row - 1, returnCol);
  if (!previous) return undefined;
  const previousMath = inlineRowComment(array, previous)?.math ?? previous;
  // A generated relation following a written logical operand can be
  // replaced or erased. Never center or cancel the row over that operand.
  const editablePrefix =
    action === 'edit-prefix' &&
    pending.phase === 'prefix' &&
    col >= 3 &&
    prefixFamily(pending.prefix) === 'relation' &&
    isLogicalConnector(array.getCell(row, col - 2)?.[1]?.command) &&
    isWholeRootExpression(array.getCell(row, col - 2)!.slice(2));
  if (
    !previous[pending.returnIndex] ||
    (pending.returnMathCell !== undefined
      ? pending.returnIndex >= previousMath.length ||
        Atom.serialize(previousMath, { defaultMode: 'math' }) !==
          pending.returnMathCell
      : Atom.serialize(previous, { defaultMode: 'math' }) !==
        pending.returnCell) ||
    model.at(model.position) !== cell[cell.length - 1] ||
    array.rows[row].some(
      (c, i) =>
        i !== col && c!.length !== 1 && !(editablePrefix && i === col - 2)
    ) ||
    (pending.phase === 'prefix'
      ? (!operand && cell.length !== 2) ||
        JSON.stringify(cell[1].toJson()) !== JSON.stringify(pending.prefix)
      : cell.length !== 1)
  )
    return undefined;
  if (pending.returnTarget) {
    const target = previous[pending.returnIndex];
    if (
      !(target instanceof ArrayAtom) ||
      !target.getCell(pending.returnTarget.row, pending.returnTarget.col)?.[
        pending.returnTarget.index
      ]
    )
      return undefined;
  }
  return { array, row, col, pending, returnCol, operand };
}

/** Remove an exhausted layout boundary inside the centered root block. No
 * mathematical atom is deleted: actual remaining atoms are hoisted in place.
 */
function collapseEmptyCenteredBoundary(
  model: _Model,
  checkOnly: boolean
): boolean {
  const location = currentArrayCell(model);
  if (
    !location ||
    model.mode !== 'math' ||
    !model.selectionIsCollapsed ||
    !continuationSelectionEditable(model) ||
    model.atoms.some((a) => ['composition', 'latex'].includes(a.type ?? ''))
  )
    return false;
  const [array, row, col] = location;
  const cell = array.getCell(row, col)!;
  if (cell.length !== 1 || model.at(model.position) !== cell[0]) return false;
  if (
    array.isCenteredPropositionStack &&
    array.rowCount === 1 &&
    model.root.body!.filter((a) => a.type !== 'first').length === 1
  ) {
    if (checkOnly) return true;
    return runAlignmentEdit(
      model,
      () => {
        model.root.removeBranch('body');
        model.root.body = [];
        model.position = 0;
      },
      'deleteContent'
    );
  }
  const board = array.parent;
  const branch = array.parentBranch;
  if (
    array.environmentName !== 'alignedat' ||
    array.rowCount !== 1 ||
    row !== 0 ||
    !(board instanceof ArrayAtom) ||
    !board.isCenteredPropositionStack ||
    !Array.isArray(branch) ||
    branch[1] !== 0 ||
    board.getCell(branch[0], 0)!.length !== 2 ||
    array.rows[0].slice(1).some((c) => c!.length !== 1)
  )
    return false;
  if (checkOnly) return true;
  return runAlignmentEdit(
    model,
    () => {
      const parts = array.getCell(0, 0)!.slice(1);
      array.setCell(0, 0, []);
      board.setCell(branch[0], 0, parts);
      const destination = board.getCell(branch[0], 0)!;
      model.position = model.offsetOf(destination[destination.length - 1]);
    },
    'deleteContent'
  );
}

/** Both keys erase the same boundary. Never move a caret to run a command:
 * veto, the undo snapshot and the live selection must see the real key origin.
 */
export function canDeleteAlignedBoundary(model: _Model): boolean {
  return joinBoundary(model, true, true);
}
export function deleteAlignedBoundary(model: _Model): boolean {
  return joinBoundary(model, false, true);
}
function joinBoundary(
  model: _Model,
  checkOnly: boolean,
  forward = false
): boolean {
  if (!model.selectionIsCollapsed) {
    if (forward && rootMathSelection(model))
      return joinRootMathRows(model, checkOnly);
    return editSelectedLane(model, false, checkOnly, forward);
  }
  const location = currentArrayCell(model);
  if (
    !location ||
    model.mode !== 'math' ||
    !continuationSelectionEditable(model) ||
    model.selectionIsPlaceholder
  )
    return false;
  const [array, at, col] = location;
  const row = forward ? at + 1 : at;
  if (row < 1 || row >= array.rowCount) return false;
  const cursor = model.at(model.position);
  if (forward && cursor !== lastRowMathAtom(array, at)) return false;
  if (forward && isRootBlock(model, array))
    return joinRootMathRows(model, checkOnly, true);
  if (array.environmentName !== 'alignedat' || array.generatedContinuation)
    return false;
  const end = rootMathEnd(array);
  const annotated = end !== array.colCount;
  if (
    col >= end ||
    (!forward &&
      (cursor !== array.getCell(row, col)![0] ||
        array.rows[row].slice(0, col).some((c) => c!.length !== 1)))
  )
    return false;
  // Only collapse multiple axes when the next step occupies the final
  // relation alone. Other cell boundaries may carry independent meaning.
  const target = end - 1;
  if (
    end > 2 &&
    (array.rows[row].slice(0, target).some((c) => c!.length !== 1) ||
      !continuationLanes(array, row)?.some((l) => l.col === target))
  )
    return false;
  const previous = array.rows[row - 1]
    .slice(0, end)
    .flatMap((c) => c!.slice(1));
  const current = array.rows[row].slice(0, end).flatMap((c) => c!.slice(1));
  if (!current.length && !forward) return false;
  // A second complete equation is not a suffix. Consume the key here so
  // native deletion cannot silently concatenate the two operands either.
  if (hasIndependentRelation(previous) && hasIndependentRelation(current))
    return checkOnly;
  const comments: Atom[] = [];
  if (annotated) {
    for (const r of [row - 1, row]) {
      const actual = array.getCell(r, end + 1)!;
      if (actual.length === 1) continue;
      const comment = literalCommentTail(actual);
      if (comment?.math.length !== 1) return false;
      if (
        comments.some((a) => a.mode === 'text' && a.value) &&
        comment.comment.some((a) => a.mode === 'text' && a.value)
      )
        comments.push(new TextAtom('', ' ', { ...comment.comment[1].style }));
      comments.push(...comment.comment.slice(comments.length ? 1 : 0));
    }
  }
  if (
    [...previous, ...current].some((a) => a.mode !== 'math') ||
    [...previous, ...current]
      .flatMap((a) => [a, ...a.children])
      .some((a) =>
        ['placeholder', 'latex', 'latexgroup', 'composition', 'error'].includes(
          a.type ?? ''
        )
      )
  )
    return false;
  if (checkOnly) return true;
  const right = array.getCell(row - 1, target)!.slice(1);
  return runAlignmentEdit(
    model,
    () => {
      const gaps = [...array.rowGaps];
      array.removeRow(row);
      array.setCell(row - 1, target, [...right, ...current]);
      if (annotated) array.setCell(row - 1, end + 1, comments);
      array.rowGaps = [...gaps.slice(0, row - 1), ...gaps.slice(row)];
      model.position = model.offsetOf(
        right[right.length - 1] ?? array.getCell(row - 1, target)![0]
      );
    },
    forward ? 'deleteContentForward' : 'deleteContent'
  );
}

/** Actual previous-row math, excluding annotation tails. Empty mathematical
 * rows have a real first-cell sentinel; selecting the array would target the
 * whole group on the next native Backspace.
 */
function lastRowMathAtom(array: ArrayAtom, row: number): Atom {
  const parts = array.rows[row]
    .slice(0, rootMathEnd(array))
    .flatMap((c) => (inlineRowComment(array, c!)?.math ?? c!).slice(1));
  return parts[parts.length - 1] ?? array.getCell(row, 0)![0];
}

function removeEmptyDeclaredRow(model: _Model, checkOnly: boolean): boolean {
  const location = currentArrayCell(model);
  if (
    !location ||
    model.mode !== 'math' ||
    !model.selectionIsCollapsed ||
    !continuationSelectionEditable(model) ||
    model.atoms.some((a) =>
      ['composition', 'latex', 'latexgroup'].includes(a.type ?? '')
    )
  )
    return false;
  const [array, row, col] = location,
    outer = array.parent,
    branch = array.parentBranch;
  if (
    array.environmentName !== 'alignedat' ||
    row < 1 ||
    array.rowCount <= array.minRows ||
    array.generatedContinuation ||
    array.continuationOrigin ||
    array.rowContinuationOrigin(row, col) ||
    model.at(model.position) !== array.getCell(row, col)![0] ||
    array.rows[row].some((c) => c!.length !== 1) ||
    (outer === model.root
      ? model.root.body!.filter((a) => a.type !== 'first').length !== 1
      : !(outer instanceof ArrayAtom) ||
        !outer.isCenteredPropositionStack ||
        !Array.isArray(branch) ||
        branch[1] !== 0 ||
        outer.getCell(branch[0], 0)!.length !== 2)
  )
    return false;
  if (checkOnly) return true;
  return runAlignmentEdit(
    model,
    () => {
      const target = lastRowMathAtom(array, row - 1),
        gaps = [...array.rowGaps];
      array.removeRow(row);
      array.rowGaps = [...gaps.slice(0, row - 1), ...gaps.slice(row)];
      model.position = model.offsetOf(target);
    },
    'deleteContent'
  );
}

function editGeneratedRow(
  model: _Model,
  relation?: string,
  checkOnly = false
): boolean {
  if (relation === undefined) {
    const firstBreak = editFirstOperatorBreak(model, true, checkOnly);
    if (firstBreak !== undefined) return firstBreak;
  }
  const boundary = currentArrayCell(model);
  if (
    relation === undefined &&
    boundary?.[1] === 0 &&
    boundary[2] === 0 &&
    isRootBlock(model, boundary[0]) &&
    (boundary[0].rowCount > 1 || boundary[0].getCell(0, 0)!.length > 1) &&
    model.root.body!.filter((a) => a.type !== 'first').length === 1 &&
    model.mode === 'math' &&
    model.selectionIsCollapsed &&
    continuationSelectionEditable(model) &&
    model.at(model.position) === boundary[0].getCell(0, 0)![0] &&
    !model.atoms.some((a) =>
      ['composition', 'latex', 'latexgroup'].includes(a.type ?? '')
    )
  )
    return checkOnly;
  // Choose the boundary before dispatching beforeinput. Once selected,
  // even a veto is final: the host may have moved the caret to another row.
  if (relation === undefined) {
    for (const edit of [
      joinRootMathRows,
      joinBoundary,
      removeEmptyDeclaredRow,
      collapseLastMathBoundary,
      collapseEmptyCenteredBoundary,
    ])
      if (edit(model, true)) return checkOnly || edit(model, false);
  }
  const location = currentArrayCell(model);
  if (
    relation === undefined &&
    location?.[0].isCenteredPropositionStack &&
    location[0].getCell(location[1], 0)!.length === 1 &&
    model.selectionIsCollapsed &&
    model.mode === 'math' &&
    continuationSelectionEditable(model) &&
    model.at(model.position) === location[0].getCell(location[1], 0)![0]
  ) {
    const [board, blank] = location;
    if (blank === 0) return false;
    if (checkOnly) return true;
    return runAlignmentEdit(
      model,
      () => {
        const previousCell = board.getCell(blank - 1, 0)!;
        const math = rootRowComment(board, previousCell)?.math ?? previousCell;
        let target = math[math.length - 1];
        if (
          target instanceof ArrayAtom &&
          target.environmentName === 'alignedat'
        )
          target = lastRowMathAtom(target, target.rowCount - 1);
        board.removeRow(blank);
        const gap = Math.min(blank, board.rowGaps.length - 1);
        if (blank <= board.rowGaps.length) {
          board.rowGaps = [
            ...board.rowGaps.slice(0, gap),
            ...board.rowGaps.slice(gap + 1),
          ];
        }
        model.position = model.offsetOf(target);
      },
      'deleteContent'
    );
  }
  const position = generatedRowPosition(model, 'edit-prefix');
  if (!position) return false;
  const { array, row, col, pending, returnCol } = position;
  const replacement =
    relation === undefined ? undefined : parseLatex(relation)[0];
  if (relation !== undefined) {
    if (!isContinuationPrefixJson(replacement?.toJson())) return false;
    replacement!.applyStyle(pending.prefix.style ?? {});
    if (
      pending.phase === 'prefix' &&
      JSON.stringify(replacement!.toJson()) === JSON.stringify(pending.prefix)
    )
      return checkOnly; // Consume a repeated suggestion without duplicating it.
  }
  const state = continuationState(
    model,
    array,
    row,
    col,
    pending.prefix,
    pending
  );
  const decision = state
    ? acceptedDecision(
        state,
        replacement
          ? {
              type: 'replace',
              text: prefixSymbol(replacement.toJson()),
              family: prefixFamily(replacement.toJson()),
            }
          : { type: 'backspace' }
      )
    : undefined;
  if (
    !decision ||
    (replacement
      ? decision.chosen !== 'replace-compatible-prefix'
      : ![
          'delete-generated-prefix',
          'cancel-empty-generated-row',
          'cancel-empty-root-row',
        ].includes(decision.chosen ?? ''))
  )
    return false;
  if (checkOnly) return true;
  const inputType = replacement ? 'insertText' : 'deleteContentBackward';
  return runAlignmentEdit(
    model,
    () => {
      const displaced = array.generatedContinuation ?? array.continuationOrigin;
      if (displaced && displaced.row !== row && displaced.row !== row + 1)
        array.rememberRowContinuation(displaced);
      if (replacement) {
        array.setCell(row, col, [replacement]);
        model.position = model.offsetOf(replacement);
        array.generatedContinuation = {
          ...pending,
          phase: 'prefix',
          prefix: structuredClone(replacement.toJson()),
          lanePrefixes: pending.lanePrefixes?.map((lane) =>
            lane.col === col
              ? { col, prefix: structuredClone(replacement.toJson()) }
              : lane
          ),
        };
      } else if (decision.chosen === 'delete-generated-prefix') {
        array.setCell(row, col, []);
        model.position = model.offsetOf(array.getCell(row, col)![0]);
        array.generatedContinuation = { ...pending, phase: 'empty' };
      } else {
        let returnAtom = array.getCell(row - 1, returnCol)![
          pending.returnIndex
        ];
        if (pending.returnTarget && returnAtom instanceof ArrayAtom) {
          returnAtom = returnAtom.getCell(
            pending.returnTarget.row,
            pending.returnTarget.col
          )![pending.returnTarget.index];
        }
        const caret = pending.commentCaret;
        const commentAtom =
          caret && array.getCell(row - 1, caret.col)?.[caret.index];
        const parent = array.parent;
        const branch = array.parentBranch;
        const centered =
          parent instanceof ArrayAtom &&
          parent.isCenteredPropositionStack &&
          Array.isArray(branch) &&
          branch[1] === 0 &&
          parent.getCell(branch[0], 0)?.length === 2;
        if (
          pending.inferredInitial &&
          row === 1 &&
          array.rowCount === 2 &&
          (centered || (parent === model.root && model.root.body?.length === 2))
        ) {
          const original = array.rows[0].flatMap((c) =>
            c!.filter((a) => a.type !== 'first')
          );
          if (centered) parent.setCell(branch[0], 0, original);
          else {
            model.root.removeBranch('body');
            model.root.body = original;
          }
        } else {
          array.removeRow(row);
          if (pending.rootBlock) {
            array.rowGaps = [
              ...array.rowGaps.slice(0, row),
              ...array.rowGaps.slice(row + 1),
            ];
          }
        }
        if (commentAtom && caret && isRowCommentAtom(commentAtom)) {
          model.mode = caret.mode;
          model.position = model.offsetOf(commentAtom);
        } else {
          model.position = model.offsetOf(
            pending.returnOuter ? array : returnAtom
          );
        }
      }
    },
    inputType
  );
}

/** Only genuinely empty centered rows can share the preceding declared group.
 * Nonempty rows and authored row gaps are boundaries, not whitespace to erase.
 */
function centeredBlankRun(board: ArrayAtom, row: number) {
  let groupRow = row - 1;
  while (groupRow >= 0 && board.getCell(groupRow, 0)!.length === 1) groupRow--;
  const parentCell = board.getCell(groupRow, 0),
    group = parentCell?.[1];
  if (
    board.getCell(row, 0)?.length !== 1 ||
    parentCell?.length !== 2 ||
    !(group instanceof ArrayAtom) ||
    group.environmentName !== 'alignedat' ||
    group.rowCount + row - groupRow > group.maxRows ||
    Array.from(
      { length: row - groupRow },
      (_, i) => board.rowGaps[groupRow + i]
    ).some((gap) => gap && (gap.dimension !== 0 || gap.unit))
  )
    return undefined;
  const lanes = continuationLanes(group, group.rowCount - 1);
  if (!lanes?.length) return undefined;
  const pending = board.generatedContinuation ?? board.continuationOrigin;
  // A changed operator is remembered only while its actual source anchor still
  // matches. Native source and rows, never this witness, provide the content.
  const memory =
    pending?.root &&
    pending.rootBlock &&
    pending.row === groupRow + 1 &&
    pending.returnCell ===
      Atom.serialize(parentCell, { defaultMode: 'math' }) &&
    prefixFamily(pending.prefix) === prefixFamily(lanes[0].prefix)
      ? pending
      : undefined;
  return { group, groupRow, lanes, memory };
}

/** Move only among existing declared lanes; root/boundary inference abstains. */
export function moveAlignedContinuation(
  model: _Model,
  direction: 'deeper' | 'parent'
): boolean {
  return moveContinuation(model, direction);
}
export function canMoveAlignedContinuation(
  model: _Model,
  direction: 'deeper' | 'parent'
): boolean {
  return moveContinuation(model, direction, true);
}
/** Expose one further axis from actual complete native operands, never text splitting. */
function lazyContinuationLane(
  array: ArrayAtom,
  row: number,
  lanes: readonly { col: number; prefix: AtomJson }[]
) {
  const last = lanes[lanes.length - 1];
  if (!last || !isLogicalConnector(last.prefix.command ?? '')) return undefined;
  const col = last.col + 2,
    annotationCol = commentPair(array);
  if (
    array.environmentName !== 'alignedat' ||
    col > 7 ||
    (col < array.colCount && annotationCol !== col) ||
    (col >= array.colCount && array.colCount >= 8)
  )
    return undefined;
  const split = (r: number) => {
    const actual = array.getCell(r, last.col)!;
    const parts = (inlineRowComment(array, actual)?.math ?? actual).slice(1);
    if (!isLogicalConnector(parts[0]?.command ?? '')) return undefined;
    const plan = naturalRootPlan(parts.slice(1));
    return plan
      ? {
          left: [parts[0], ...plan.initialCells[0]],
          right: plan.initialCells[1],
          prefix: repeatedOperator(plan.activePrefix).toJson(),
        }
      : undefined;
  };
  const current = split(row - 1);
  if (
    !current ||
    describeAxisOrder([
      ...lanes.map((l) => prefixFamily(l.prefix)),
      prefixFamily(current.prefix),
    ]).kind !== 'ordered'
  )
    return undefined;
  const rows = Array.from({ length: row }, (_, r) => split(r));
  if (
    rows.some(
      (parts) =>
        parts && prefixFamily(parts.prefix) !== prefixFamily(current.prefix)
    )
  )
    return undefined;
  return {
    col,
    fromCol: last.col,
    prefix: current.prefix,
    rows,
    reuseComment: array.colCount === 8 && annotationCol === col,
  };
}

function moveContinuation(
  model: _Model,
  direction: 'deeper' | 'parent',
  checkOnly = false
): boolean {
  if (!['deeper', 'parent'].includes(direction)) return false;
  const location = currentArrayCell(model);
  if (
    direction === 'deeper' &&
    location?.[0].isCenteredPropositionStack &&
    model.mode === 'math' &&
    model.selectionIsCollapsed &&
    continuationSelectionEditable(model)
  ) {
    const [board, blank] = location;
    const cell = board.getCell(blank, 0)!;
    const run = centeredBlankRun(board, blank);
    if (
      cell.length !== 1 ||
      model.root.body!.filter((a) => a.type !== 'first').length !== 1 ||
      model.at(model.position) !== cell[0] ||
      !run
    )
      return false;
    const { group, groupRow, lanes, memory } = run;
    if (checkOnly) return true;
    return runAlignmentEdit(
      model,
      () => {
        const newRows = blank - groupRow,
          previousRow = group.rowCount + newRows - 2,
          groupGaps = [...group.rowGaps],
          boardGaps = [...board.rowGaps];
        const remembered = memory?.prefix;
        const lane =
          remembered &&
          prefixFamily(remembered) === prefixFamily(lanes[0].prefix)
            ? { ...lanes[0], prefix: remembered }
            : lanes[0];
        const restoredLanes = [lane, ...lanes.slice(1)].map((actual) => {
          const choice = memory?.rootLanePrefixes?.find(
            (choice) => choice.col === actual.col
          );
          return choice &&
            prefixFamily(choice.prefix) === prefixFamily(actual.prefix)
            ? { ...actual, prefix: choice.prefix }
            : actual;
        });
        const firstLane = restoredLanes[0];
        const prefix = fromJson(structuredClone(firstLane.prefix));
        for (let i = 0; i < newRows; i++) group.addRowAfter(group.rowCount - 1);
        group.rowGaps = Array.from(
          { length: group.rowCount - 1 },
          (_, i) => groupGaps[i] ?? { dimension: 0 }
        );
        group.setCell(previousRow + 1, firstLane.col, [prefix]);
        for (let i = blank; i > groupRow; i--) board.removeRow(i);
        board.rowGaps = [
          ...boardGaps.slice(0, groupRow),
          ...boardGaps.slice(blank),
        ];
        if (board.rowCount === 1) {
          board.setCell(0, 0, []);
          model.root.removeBranch('body');
          model.root.body = [group];
        }
        model.position = model.offsetOf(prefix);
        group.generatedContinuation = {
          version: 1,
          row: previousRow + 1,
          col: firstLane.col,
          phase: 'prefix',
          prefix: structuredClone(firstLane.prefix),
          returnCol: firstLane.col,
          returnAxisCol: firstLane.col,
          returnIndex: group.getCell(previousRow, firstLane.col)!.length - 1,
          returnCell: Atom.serialize(
            group.getCell(previousRow, firstLane.col)!,
            {
              defaultMode: 'math',
            }
          ),
          lanePrefixes: restoredLanes,
        };
      },
      'insertText'
    );
  }
  const position = generatedRowPosition(
    model,
    direction === 'deeper' ? 'descend' : 'empty'
  );
  if (!position) return false;
  const { array, row, col, pending, operand } = position;
  if (pending.phase !== 'prefix' && !pending.root) return false;
  const lanes = [
    ...(pending.lanePrefixes ?? continuationLanes(array, row - 1) ?? []),
  ];
  const lazyLane = lazyContinuationLane(array, row, lanes);
  if (lazyLane) lanes.push({ col: lazyLane.col, prefix: lazyLane.prefix });
  if (!lanes?.length) return false;
  const state = continuationState(
    model,
    array,
    row,
    col,
    pending.prefix,
    pending
  );
  if (state && lazyLane) {
    state.axes.push({
      id: state.scope + ':col:' + lazyLane.col,
      scope: state.scope,
      family: prefixFamily(lazyLane.prefix),
      symbol: prefixSymbol(lazyLane.prefix),
    });
  }
  const event = direction === 'deeper' ? 'descend' : 'ascend';
  if (operand && state?.pending) {
    state.control = Control.written;
    state.pending.text = Atom.serialize(operand, { defaultMode: 'math' });
  }
  const decision = state
    ? acceptedDecision(state, { type: event, completeOperand: !!operand })
    : undefined;
  if (decision?.chosen !== (operand ? 'descend-after-operand' : event))
    return false;
  const next = decision.after.active - 1;
  if (next < -1 || next >= lanes.length) return false;
  const target = lanes[next];
  if (
    target &&
    (!isContinuationPrefixJson(target.prefix) ||
      target.col < 1 ||
      (target.col >= array.colCount && target.col !== lazyLane?.col) ||
      target.col % 2 !== 1)
  )
    return false;
  if (checkOnly) return true;
  const prefix = target ? fromJson(structuredClone(target.prefix)) : undefined;
  return runAlignmentEdit(
    model,
    () => {
      const materialized = lazyLane?.col === target?.col ? lazyLane : undefined;
      const caret = pending.commentCaret;
      const commentAtom =
        materialized &&
        caret &&
        array.getCell(row - 1, caret.col)?.[caret.index];
      if (materialized) {
        const comments = materialized.reuseComment
          ? array.rows.map((cells) => cells[materialized.col]!.slice(1))
          : undefined;
        if (!materialized.reuseComment)
          array.insertColumnPair((materialized.fromCol + 1) / 2);
        for (let r = 0; r < row; r++) {
          const parts = materialized.rows[r];
          if (parts) {
            array.setCell(r, materialized.fromCol, parts.left);
            array.setCell(r, materialized.col, [
              ...parts.right,
              ...(comments?.[r] ?? []),
            ]);
          }
        }
      }
      if (!operand) array.setCell(row, col, []);
      if (prefix) array.setCell(row, target.col, [prefix]);
      model.position = model.offsetOf(prefix ?? array.getCell(row, 0)![0]);
      array.generatedContinuation = {
        ...pending,
        // The extra pair can shift a comment or fold it into a math cell.
        ...(commentAtom &&
          caret &&
          isCellBranch(commentAtom.parentBranch) && {
            commentCaret: {
              ...caret,
              col: commentAtom.parentBranch[1],
              index: commentAtom.siblings.indexOf(commentAtom),
            },
          }),
        col: target?.col ?? 0,
        root: !target,
        phase: target ? 'prefix' : 'empty',
        prefix: structuredClone(target?.prefix ?? pending.prefix),
        returnCol: materialized ? materialized.col : (pending.returnCol ?? col),
        returnAxisCol: pending.returnAxisCol ?? pending.returnCol ?? col,
        returnIndex: materialized
          ? array.getCell(row - 1, materialized.col)!.length - 1
          : pending.returnIndex,
        returnCell: materialized
          ? Atom.serialize(array.getCell(row - 1, materialized.col), {
              defaultMode: 'math',
            })
          : pending.returnCell,
        lanePrefixes: structuredClone(
          lazyLane && !materialized ? lanes.slice(0, -1) : lanes
        ),
      };
    },
    'insertText'
  );
}

function activeRawComment(model: _Model, requireEditable = true) {
  const tail = rawRootComment(model.root);
  if (
    !tail ||
    model.selection.ranges.length !== 1 ||
    (requireEditable && !continuationSelectionEditable(model))
  )
    return undefined;
  const [start, end] = range(model.selection),
    body = model.root.body!;
  const a = model.at(start),
    b = model.at(end);
  if (
    a.parent !== model.root ||
    b.parent !== model.root ||
    a.parentBranch !== 'body' ||
    b.parentBranch !== 'body' ||
    body.indexOf(a) <
      (model.mode === 'text' ? tail.separator : tail.textStart) ||
    body.indexOf(b) <
      (model.mode === 'text' && model.selectionIsCollapsed
        ? tail.separator
        : tail.textStart)
  )
    return undefined;
  return tail;
}

function rawMathTarget(math: readonly Atom[]): Atom {
  const parts = math.filter((a) => a.type !== 'first'),
    plan = naturalRootPlan(parts);
  return plan?.right?.relation ?? plan?.logical ?? math[math.length - 1];
}

function editRawComment(
  model: _Model,
  text: string | undefined,
  checkOnly = false,
  explicit = false
): boolean {
  const root = model.root,
    body = root.body ?? [],
    tail = rawRootComment(root),
    math = tail?.math ?? body,
    cursor = model.at(model.position);
  if (
    !body.length ||
    (!tail && !model.mathfield.options.experimentalRowContinuation) ||
    !model.selectionIsCollapsed ||
    !continuationSelectionEditable(model) ||
    cursor.parent !== root ||
    cursor.parentBranch !== 'body' ||
    model.atoms.some((a) =>
      ['composition', 'latex', 'latexgroup'].includes(a.type ?? '')
    ) ||
    (!tail && math.length > 1 && !rootMathRowEligible(math.slice(1))) ||
    math.some(
      (a) =>
        a instanceof ArrayAtom &&
        (a.isRootPropositionStack || a.environmentName === 'alignedat')
    ) ||
    (text === undefined &&
      (model.mode !== 'math' ||
        (!explicit &&
          ((cursor !== math[math.length - 1] &&
            (!tail || cursor !== rawMathTarget(math))) ||
            (math.length > 1 && !hasCompleteOperand(math.slice(1)))))))
  )
    return false;
  if (text === undefined && tail) {
    if (checkOnly) return true;
    model.mode = 'text';
    model.position = model.offsetOf(body[body.length - 1]);
    model.mathfield.stopCoalescingUndo();
    return true;
  }
  if (tail?.comment.slice(1).some((a) => a.mode !== 'text')) return false;
  const old = tail?.comment.filter((a) => a.mode === 'text') ?? [],
    style = old[0]?.style ?? {};
  if (
    text !== undefined &&
    (old.map((a) => a.value ?? '').join('') === text ||
      (text &&
        old.some((a) => JSON.stringify(a.style) !== JSON.stringify(style))))
  )
    return false;
  if (checkOnly) return true;
  return runAlignmentEdit(
    model,
    () => {
      if (tail) for (const a of tail.comment) root.removeChild(a);
      if (text !== '') {
        const comment =
          text === undefined
            ? [new TextAtom('', '', {})]
            : Array.from(
                text,
                (ch) => new TextAtom(ch === ' ' ? '\\ ' : '', ch, style)
              );
        root.addChildrenAfter(
          [
            tail?.comment[0] ??
              new SpacingAtom({ command: '\\qquad', mode: 'math' }),
            ...comment,
          ],
          root.body![root.body!.length - 1]
        );
      }
      model.mode = text === '' ? 'math' : 'text';
      model.position = model.offsetOf(root.body![root.body!.length - 1]);
    },
    text === '' ? 'deleteContent' : 'insertText',
    text
  );
}

function activeComment(model: _Model, requireEditable = true) {
  const location = currentArrayCell(model);
  if (
    !location ||
    model.selection.ranges.length !== 1 ||
    (requireEditable && !continuationSelectionEditable(model)) ||
    model.at(model.position).parent !== location[0]
  )
    return undefined;
  const [array, row, col] = location;
  const inline = inlineRowComment(array, array.getCell(row, col)!);
  if (!inline && commentPair(array) !== col) return undefined;
  const [start, end] = range(model.selection),
    cell = array.getCell(row, col)!;
  if (!cell.includes(model.at(start)) || !cell.includes(model.at(end)))
    return undefined;
  if (
    inline &&
    (cell.indexOf(model.at(start)) <
      (model.mode === 'text' ? inline.separator : inline.textStart) ||
      cell.indexOf(model.at(end)) <
        (model.mode === 'text' && model.selectionIsCollapsed
          ? inline.separator
          : inline.textStart))
  )
    return undefined;
  return { array, row, col, inline };
}
/** Whether this actual native atom belongs to the dedicated comment pair. */
export function isRowCommentAtom(atom: Atom): boolean {
  const raw = atom.parent ? rawRootComment(atom.parent) : undefined;
  if (raw) return atom.parent!.body!.indexOf(atom) >= raw.textStart;
  if (!(atom.parent instanceof ArrayAtom) || !isCellBranch(atom.parentBranch))
    return false;
  const cell = atom.parent.getCell(...atom.parentBranch)!;
  const inline = inlineRowComment(atom.parent, cell);
  return inline
    ? cell.indexOf(atom) >= inline.textStart
    : commentPair(atom.parent) === atom.parentBranch[1];
}
/** Actual primitive text members of one owned literal annotation, for native
 * deletion. Scope is read once instead of reclassifying each selected character.
 */
export function literalRowCommentAtoms(
  atom: Atom
): readonly Atom[] | undefined {
  if (atom.mode !== 'text' || !isRowCommentAtom(atom)) return undefined;
  const parent = atom.parent!,
    cell = atom.siblings,
    inline =
      parent instanceof ArrayAtom
        ? inlineRowComment(parent, cell)
        : rawRootComment(parent);
  const text = cell
    .slice(inline?.textStart ?? 0)
    .filter((a) => a.mode === 'text');
  return text.every(
    (a) =>
      (a.type === 'text' || a.type === 'mord') &&
      typeof a.value === 'string' &&
      !a.children.length &&
      !a.args?.length
  )
    ? text
    : undefined;
}

/** Test the owned text scope without changing mode, selection or history. */
export function isInRowComment(model: _Model): boolean {
  return !!activeRawComment(model, false) || !!activeComment(model, false);
}
function retainContinuation(
  array: ArrayAtom,
  pending: GeneratedContinuation | undefined,
  origin: GeneratedContinuation | undefined
): void {
  if (pending) array.generatedContinuation = pending;
  else if (origin) {
    array.generatedContinuation = origin;
    array.isDirty = true;
  }
}

const MAX_COMMENT_LENGTH = 4096;
function validLiteralCommentText(text: unknown): text is string {
  return (
    typeof text === 'string' &&
    text.length <= MAX_COMMENT_LENGTH &&
    !/[\u0000-\u001f\u007f\u2028\u2029]/u.test(text)
  );
}
/** Validate retained + inserted literal content before native input/paste mutates. */
export function canInsertRowCommentText(
  model: _Model,
  text: string,
  options: InsertOptions = {}
): boolean {
  const raw = activeRawComment(model),
    context = raw ? undefined : activeComment(model);
  if ((!raw && !context) || !validLiteralCommentText(text)) return false;
  const cell = raw
      ? model.root.body!
      : context!.array.getCell(context!.row, context!.col)!,
    textStart = raw?.textStart ?? context?.inline?.textStart ?? 0,
    length = cell
      .slice(textStart)
      .reduce(
        (sum, a) => sum + (a.mode === 'text' ? (a.value?.length ?? 0) : 0),
        0
      );
  const removed =
    !options.insertionMode || options.insertionMode === 'replaceSelection'
      ? model
          .getAtoms(range(model.selection))
          .reduce(
            (sum, a) => sum + (a.mode === 'text' ? (a.value?.length ?? 0) : 0),
            0
          )
      : 0;
  return length - removed + text.length <= MAX_COMMENT_LENGTH;
}

/** Enter/create the final literal text pair after the current last math axis. */
export function enterRowComment(model: _Model): boolean {
  return enterComment(model);
}
export function canEnterRowComment(model: _Model): boolean {
  return allowsRowKeys(model) && enterComment(model, true);
}
// Only an existing deeper axis of this generated row can be selected.
export function rowTabAction(
  model: _Model
): 'descend' | 'comment' | 'stay' | undefined {
  if (!model.selectionIsCollapsed || isInRowComment(model)) return undefined;
  if (
    currentArrayCell(model)?.[0].isCenteredPropositionStack &&
    canMoveAlignedContinuation(model, 'deeper')
  )
    return 'descend';
  const position = generatedRowPosition(model, 'descend');
  if (position) {
    if (position.pending.phase !== 'prefix') return undefined;
    if (canMoveAlignedContinuation(model, 'deeper')) return 'descend';
    return position.operand ? undefined : 'stay';
  }
  const atom = model.at(model.position);
  if (atom.type === 'first' && atom.siblings.length === 1) return undefined;
  return canEnterRowComment(model) ? 'comment' : undefined;
}

function isCommentBoundary(
  array: ArrayAtom,
  row: number,
  col: number
): boolean {
  const cell = array.getCell(row, col)!;
  // An isolated continuation sign (including a reimported one) is a
  // navigation point. An authored left operand followed by "=" is unfinished.
  if (
    cell.length === 2 &&
    isContinuationPrefixJson(cell[1].toJson()) &&
    array.rows[row].slice(0, col).every((c) => c!.length === 1)
  )
    return true;
  return hasCompleteOperand(cell.slice(1));
}

// An explicit shortcut can address a row from its middle. Keep the return
// atom only for that live annotation. Native undo reconstructs the tree and
// automatically discards this optional cursor hint.
const commentReturns = new WeakMap<Atom, Atom>();

export function advanceMatrixOperation(model: _Model): boolean {
  if (
    !model.selectionIsCollapsed ||
    model.mode !== 'math' ||
    model.mathfield.hasEditablePrompts
  )
    return false;
  const { parent, parentBranch } = model.at(model.position);
  if (
    !(parent instanceof ArrayAtom) ||
    !Array.isArray(parentBranch) ||
    !parent.operationTarget
  )
    return false;
  const next = parentBranch[0] + 1;
  if (next >= parent.rowCount) model.announce('plonk');
  else {
    setPositionInCell(model, parent, next, 0, 'end');
    model.mathfield.stopCoalescingUndo();
    model.announce('move down');
  }
  return true;
}

// Ctrl+Alt+M inside a matrix addresses the operation opposite this row.
// Outside it, the same shortcut still opens the outer derivation comment.
function matrixOperation(model: _Model, checkOnly: boolean): boolean {
  const location = currentArrayCell(model);
  if (!location || model.mode !== 'math') return false;
  const [array, row] = location;
  const cursor = model.at(model.position);
  if (cursor.parent !== array) return false;
  const target = array.operationTarget;
  if (target) {
    if (checkOnly) return true;
    const origin =
      model.operationReturn?.operations === array
        ? model.operationReturn.cursor
        : undefined;
    model.operationReturn = undefined;
    const branch = origin?.parentBranch;
    if (origin?.parent === target && isCellBranch(branch)) {
      const cell = target.getCell(
        row,
        Math.min(branch[1], target.colCount - 1)
      )!;
      const index = Math.max(0, origin.siblings.indexOf(origin));
      model.setPositionHandlingPlaceholder(
        model.offsetOf(cell[Math.min(index, cell.length - 1)])
      );
    } else setPositionInCell(model, target, row, target.colCount - 1, 'end');
    return true;
  }
  const owner =
    array.environmentName === 'array' && array.parent instanceof LeftRightAtom
      ? array.parent
      : array;
  if (
    !isStructuredOperand(owner) ||
    !(
      owner.parent === model.root ||
      (owner.parent instanceof ArrayAtom &&
        (owner.parent.isCenteredPropositionStack ||
          owner.parent.environmentName === 'alignedat'))
    )
  )
    return false;
  const existing = owner.rightSibling?.rightSibling;
  if (existing instanceof ArrayAtom && existing.operationTarget === array) {
    if (!checkOnly) {
      model.operationReturn = { operations: existing, cursor };
      setPositionInCell(model, existing, row, 0, 'end');
    }
    return true;
  }
  if (checkOnly) return true;
  return runAlignmentEdit(
    model,
    () => {
      const operations = new ArrayAtom(
        'array',
        Array.from({ length: array.rowCount }, () => [[]]),
        [],
        {
          columns: [{ align: 'l' }],
          preserveRows: true,
          mathstyleName: 'textstyle',
        }
      );
      owner.parent!.addChildrenAfter(
        [new SpacingAtom({ command: '\\qquad', mode: 'math' }), operations],
        owner
      );
      model.operationReturn = { operations, cursor };
      // Moving into the new cell must leave the pre-edit undo selection intact.
      model.position = model.offsetOf(operations.getCell(row, 0)![0]);
    },
    'insertText'
  );
}

export function canToggleRowComment(model: _Model): boolean {
  if (
    !model.selectionIsCollapsed ||
    !continuationSelectionEditable(model) ||
    model.mode === 'latex' ||
    model.atoms.some((a) =>
      ['composition', 'latex', 'latexgroup'].includes(a.type ?? '')
    )
  )
    return false;
  return (
    isInRowComment(model) ||
    matrixOperation(model, true) ||
    enterComment(model, true, true)
  );
}

export function toggleRowComment(model: _Model): boolean {
  if (!canToggleRowComment(model)) return false;
  if (matrixOperation(model, true)) return matrixOperation(model, false);
  const cursor = model.at(model.position);
  if (!isInRowComment(model)) {
    if (!enterComment(model, false, true)) return false;
    commentReturns.set(model.at(model.position).firstSibling, cursor);
    return true;
  }
  const target = commentReturns.get(cursor.firstSibling);
  commentReturns.delete(cursor.firstSibling);
  if (!leaveRowComment(model)) return false;
  if (target && model.offsetOf(target) >= 0) {
    const actual = model.at(model.position);
    if (
      target.parent === actual.parent &&
      (!isCellBranch(target.parentBranch) ||
        (isCellBranch(actual.parentBranch) &&
          target.parentBranch[0] === actual.parentBranch[0])) &&
      !isRowCommentAtom(target)
    )
      model.position = model.offsetOf(target);
  }
  return true;
}

function enterComment(
  model: _Model,
  checkOnly = false,
  explicit = false
): boolean {
  const location = currentArrayCell(model);
  if (!location) return editRawComment(model, undefined, checkOnly, explicit);
  if (
    !location ||
    model.mode !== 'math' ||
    !model.selectionIsCollapsed ||
    !continuationSelectionEditable(model) ||
    model.at(model.position).parent !== location[0] ||
    model.atoms.some((a) =>
      ['composition', 'latex', 'latexgroup'].includes(a.type ?? '')
    )
  )
    return false;
  const [array, row, currentCol] = location;
  const col =
    explicit && array.environmentName === 'alignedat'
      ? rootMathEnd(array) - 1
      : currentCol;
  const lastCell = array.getCell(row, array.colCount - 1)!;
  const existingTail =
    array.environmentName === 'alignedat'
      ? inlineRowComment(array, lastCell)
      : undefined;
  if (existingTail) {
    const target = commentMathTarget(
      array,
      row,
      array.colCount - 1,
      existingTail
    );
    if (
      explicit ||
      (col === target.col &&
        (model.at(model.position) === target.cell[target.cell.length - 1] ||
          (model.at(model.position) === target.cell[1] &&
            isContinuationPrefixJson(target.cell[1]?.toJson()))) &&
        !canMoveAlignedContinuation(model, 'deeper'))
    ) {
      if (checkOnly) return true;
      model.mode = 'text';
      model.position = model.offsetOf(lastCell[lastCell.length - 1]);
      model.mathfield.stopCoalescingUndo();
      return true;
    }
  }
  const full =
    array.environmentName === 'alignedat' &&
    array.colCount === 8 &&
    col === 7 &&
    commentPair(array) === undefined;
  if ((array.isCenteredPropositionStack && isRootBlock(model, array)) || full) {
    const cell = array.getCell(row, col)!,
      inline = inlineRowComment(array, cell),
      math = inline?.math ?? cell;
    if (
      (!explicit &&
        ((model.at(model.position) !== math[math.length - 1] &&
          !(full && inline && model.at(model.position) === math[1])) ||
          (!full && math.length > 1 && !hasCompleteOperand(math.slice(1))))) ||
      (full
        ? !isContinuationPrefixJson(math[1]?.toJson()) ||
          (math.length > 2 && !hasCompleteOperand(math.slice(2)))
        : math.length > 1 && !rootMathRowEligible(math.slice(1)))
    )
      return false;
    if (checkOnly) return true;
    if (inline) {
      model.mode = 'text';
      model.position = model.offsetOf(cell[cell.length - 1]);
      model.mathfield.stopCoalescingUndo();
      return true;
    }
    const pending = preserveCommentReturn(
        array,
        row,
        col,
        math,
        array.generatedContinuation
      ),
      origin = preserveCommentReturn(
        array,
        row,
        col,
        math,
        array.continuationOrigin
      );
    return runAlignmentEdit(
      model,
      () => {
        array.setCell(row, col, [
          ...math.slice(1),
          new SpacingAtom({ command: '\\qquad', mode: 'math' }),
          new TextAtom('', '', {}),
        ]);
        if (full) retainContinuation(array, pending, origin);
        model.mode = 'text';
        model.position = model.offsetOf(array.getCell(row, col)!.slice(-1)[0]);
      },
      'insertText'
    );
  }
  const existing = commentPair(array),
    mathEnd = existing === undefined ? array.colCount : array.colCount - 2;
  if (
    array.environmentName !== 'alignedat' ||
    col !== mathEnd - 1 ||
    (!explicit &&
      ((model.at(model.position) !== array.getCell(row, col)!.slice(-1)[0] &&
        !(
          existing !== undefined &&
          array.getCell(row, existing)!.length > 1 &&
          model.at(model.position) === array.getCell(row, col)![1] &&
          isContinuationPrefixJson(array.getCell(row, col)![1]?.toJson())
        )) ||
        !isCommentBoundary(array, row, col) ||
        canMoveAlignedContinuation(model, 'deeper'))) ||
    (existing === undefined && array.colCount >= 8)
  )
    return false;
  if (checkOnly) return true;
  if (
    existing !== undefined &&
    array.getCell(row, existing)!.some((a) => a.mode === 'text')
  ) {
    model.mode = 'text';
    model.position = model.offsetOf(array.getCell(row, existing)!.slice(-1)[0]);
    model.mathfield.stopCoalescingUndo();
    return true;
  }
  const pending = array.generatedContinuation,
    origin = array.continuationOrigin;
  return runAlignmentEdit(
    model,
    () => {
      if (existing === undefined) array.insertColumnPair(array.colCount / 2);
      const target = array.colCount - 1;
      array.setCell(row, target, [
        new SpacingAtom({ command: '\\qquad', mode: 'math' }),
        new TextAtom('', '', {}),
      ]);
      retainContinuation(array, pending, origin);
      model.mode = 'text';
      model.position = model.offsetOf(array.getCell(row, target)!.slice(-1)[0]);
    },
    'insertText'
  );
}

/** Last actual mathematical cell in this row, excluding its annotation.
 * Unknown nonempty math is a boundary too; never jump past it to an earlier axis.
 */
function commentMathTarget(
  array: ArrayAtom,
  row: number,
  col: number,
  inline: ReturnType<typeof inlineRowComment>
) {
  if (inline && array.isCenteredPropositionStack)
    return { col, cell: inline.math };
  const limit = inline ? col : col - 2;
  for (let c = limit; c >= 0; c--) {
    const actual = array.getCell(row, c)!;
    const cell = inlineRowComment(array, actual)?.math ?? actual;
    if (cell.length > 1) return { col: c, cell };
  }
  return { col: limit, cell: inline?.math ?? array.getCell(row, limit)! };
}

/** Return to the last mathematical axis while keeping all comment text. */
export function leaveRowComment(model: _Model): boolean {
  const raw = activeRawComment(model);
  if (raw && model.mode !== 'latex') {
    model.mode = 'math';
    model.position = model.offsetOf(rawMathTarget(raw.math));
    model.mathfield.stopCoalescingUndo();
    return true;
  }
  const context = activeComment(model);
  if (!context || model.mode === 'latex') return false;
  const { array, row, col, inline } = context,
    math = commentMathTarget(array, row, col, inline).cell,
    target =
      !array.isCenteredPropositionStack &&
      isContinuationPrefixJson(math[1]?.toJson())
        ? math[1]
        : math[math.length - 1];
  model.mode = 'math';
  model.position = model.offsetOf(target);
  model.mathfield.stopCoalescingUndo();
  return true;
}

/** Remove an actually empty comment, retaining other rows' explicit roles. */
export function removeEmptyRowComment(model: _Model): boolean {
  return removeEmptyComment(model);
}
export function canRemoveEmptyRowComment(model: _Model): boolean {
  return removeEmptyComment(model, true);
}
function removeEmptyComment(model: _Model, checkOnly = false): boolean {
  const raw = activeRawComment(model);
  if (raw && model.mode === 'text' && model.selectionIsCollapsed) {
    if (raw.comment.slice(1).some((a) => a.mode !== 'text' || a.value !== ''))
      return false;
    if (checkOnly) return true;
    return runAlignmentEdit(
      model,
      () => {
        for (const a of raw.comment) model.root.removeChild(a);
        model.mode = 'math';
        model.position = model.offsetOf(raw.math[raw.math.length - 1]);
      },
      'deleteContent'
    );
  }
  const context = activeComment(model);
  if (!context || model.mode !== 'text' || !model.selectionIsCollapsed)
    return false;
  const { array, row, col, inline } = context;
  if (
    array
      .getCell(row, col)!
      .slice(inline?.textStart ?? 0)
      .some(
        (a) =>
          a.type !== 'first' &&
          a.type !== 'spacing' &&
          (a.mode !== 'text' || a.value !== '')
      )
  )
    return false;
  if (checkOnly) return true;
  const pending = inline
      ? preserveCommentReturn(
          array,
          row,
          col,
          inline.math,
          array.generatedContinuation
        )
      : array.generatedContinuation,
    origin = inline
      ? preserveCommentReturn(
          array,
          row,
          col,
          inline.math,
          array.continuationOrigin
        )
      : array.continuationOrigin,
    otherComments = array.rows.some(
      (r, i) => i !== row && r[col]!.some((a) => a.mode === 'text')
    ),
    target = commentMathTarget(array, row, col, inline).cell.slice(-1)[0];
  return runAlignmentEdit(
    model,
    () => {
      if (inline) array.setCell(row, col, inline.math.slice(1));
      else if (otherComments) array.setCell(row, col, []);
      else array.removeColumnPair((col - 1) / 2);
      retainContinuation(array, pending, origin);
      model.mode = 'math';
      model.position = model.offsetOf(
        inline ? array.getCell(row, col)!.slice(-1)[0] : target
      );
    },
    'deleteContent'
  );
}

/** Chosen root remains root, even when its mathematical text contains '='. */
function continueAnnotatedRoot(
  model: _Model,
  array: ArrayAtom,
  row: number,
  math: readonly Atom[],
  checkOnly: boolean
): boolean {
  if (
    array.rowCount >= array.maxRows ||
    (math.length > 1 && !rootMathRowEligible(math.slice(1)))
  )
    return false;
  const decision = acceptedDecision(
    rootBlockState(array, row, nativeArrayScope(array)),
    {
      type: 'continue',
    }
  );
  if (decision?.chosen !== 'continue' || decision.after.active !== 0)
    return false;
  if (checkOnly) return true;
  return runAlignmentEdit(model, () => {
    const gaps = [...array.rowGaps];
    array.addRowAfter(row);
    array.setCell(row + 1, 0, []);
    // Only shift an existing explicit gap sequence. Implicit trailing zero
    // gaps need no entry; appending at array.length would attach a new gap to
    // an unrelated earlier row when native rowGaps is shorter than rowCount.
    if (row < gaps.length) {
      array.rowGaps = [
        ...gaps.slice(0, row + 1),
        { dimension: 0 },
        ...gaps.slice(row + 1),
      ];
    }
    model.mode = 'math';
    model.position = model.offsetOf(array.getCell(row + 1, 0)![0]);
  });
}

/** Enter within the text zone retains the entire annotation on its original
 * row and continues the last declared mathematical axis in one transaction.
 */
export function continueRowComment(model: _Model): boolean {
  return continueComment(model);
}
export function canContinueRowComment(model: _Model): boolean {
  return continueComment(model, true);
}
function continueComment(model: _Model, checkOnly = false): boolean {
  if (
    model.mode === 'latex' ||
    !model.selectionIsCollapsed ||
    model.atoms.some((a) =>
      ['composition', 'latex', 'latexgroup'].includes(a.type ?? '')
    )
  )
    return false;
  if (activeRawComment(model)) return continueNaturalRoot(model, checkOnly);
  const context = activeComment(model);
  if (!context) return false;
  const { array, row, col, inline } = context;
  if (inline && array.isCenteredPropositionStack)
    return continueAnnotatedRoot(model, array, row, inline.math, checkOnly);
  const { col: mathCol, cell } = commentMathTarget(array, row, col, inline);
  const plan = alignedStep(array, row, mathCol, cell);
  if (!plan || array.rowCount >= array.maxRows) return false;
  const { step } = plan;
  const prefix = array.getCell(row, step)![1];
  const state = continuationState(model, array, row, step, prefix.toJson()),
    decision = state
      ? acceptedDecision(state, { type: 'continue' })
      : undefined;
  if (decision?.chosen !== 'continue') return false;
  if (checkOnly) return true;
  const commentCaret = {
    col,
    index: array.getCell(row, col)!.indexOf(model.at(model.position)),
    mode: model.mode as 'text' | 'math',
  };
  const repeated = repeatedOperator(prefix),
    // Keep only the selected axis when the wider layout is ambiguous.
    lanes = continuationLanes(array, row) ?? [
      { col: step, prefix: structuredClone(prefix.toJson()) },
    ],
    returnCell = Atom.serialize(array.getCell(row, mathCol)!, {
      defaultMode: 'math',
    });
  return runAlignmentEdit(model, () => {
    const gaps = [...array.rowGaps];
    array.addRowAfter(row);
    array.setCell(row + 1, step, [repeated]);
    array.rowGaps = [
      ...gaps.slice(0, row + 1),
      { dimension: 0 },
      ...gaps.slice(row + 1),
    ];
    array.generatedContinuation = {
      version: 1,
      row: row + 1,
      col: step,
      phase: 'prefix',
      prefix: repeated.toJson(),
      commentCaret,
      returnCol: mathCol,
      returnAxisCol: step,
      returnIndex: cell.length - 1,
      returnCell,
      lanePrefixes: lanes,
      ...inlineReturnWitness(array, array.getCell(row, mathCol)!),
    };
    model.mode = 'math';
    model.position = model.offsetOf(repeated);
  });
}

/** Set literal text in the current row's explicitly authored final comment pair.
 * Empty text removes the comment, retaining the group. No math cell is converted.
 */
export function setRowComment(model: _Model, text: string): boolean {
  // Technical bounded single-line slice; no LaTeX is interpreted in this argument.
  if (
    model.mode === 'latex' ||
    model.atoms.some((a) => a.type === 'composition') ||
    !validLiteralCommentText(text) ||
    !model.selectionIsCollapsed
  )
    return false;
  const location = currentArrayCell(model);
  if (!location) return allowsRowKeys(model) && editRawComment(model, text);
  const [array, row] = location;
  const targetCol = array.colCount - 1,
    actual = array.getCell(row, targetCol)!;
  const inline = inlineRowComment(array, actual);
  const rootInline =
    array.isCenteredPropositionStack && isRootBlock(model, array);
  const fullInline =
    array.environmentName === 'alignedat' &&
    array.colCount === 8 &&
    commentPair(array) === undefined;
  if (inline || rootInline || fullInline) {
    const math = inline?.math ?? actual;
    if (
      !continuationSelectionEditable(model) ||
      (!inline &&
        (rootInline
          ? math.length > 1 && !rootMathRowEligible(math.slice(1))
          : !isContinuationPrefixJson(math[1]?.toJson()) ||
            (math.length > 2 && !hasCompleteOperand(math.slice(2)))))
    )
      return false;
    if (inline?.comment.slice(1).some((a) => a.mode !== 'text')) return false;
    const old = inline?.comment.filter((a) => a.mode === 'text') ?? [];
    const oldText = old.map((a) => a.value ?? '').join(''),
      style = old[0]?.style ?? {};
    if (
      oldText === text ||
      (text &&
        old.some((a) => JSON.stringify(a.style) !== JSON.stringify(style)))
    )
      return false;
    const pending = preserveCommentReturn(
        array,
        row,
        targetCol,
        math,
        array.generatedContinuation
      ),
      origin = preserveCommentReturn(
        array,
        row,
        targetCol,
        math,
        array.continuationOrigin
      );
    return runAlignmentEdit(
      model,
      () => {
        array.setCell(row, targetCol, [
          ...math.slice(1),
          ...(text
            ? [
                inline?.comment[0] ??
                  new SpacingAtom({ command: '\\qquad', mode: 'math' }),
                ...Array.from(
                  text,
                  (ch) => new TextAtom(ch === ' ' ? '\\ ' : '', ch, style)
                ),
              ]
            : []),
        ]);
        if (fullInline) retainContinuation(array, pending, origin);
        model.mode = text ? 'text' : 'math';
        model.position = model.offsetOf(
          array.getCell(row, targetCol)!.slice(-1)[0]
        );
      },
      text ? 'insertText' : 'deleteContent',
      text
    );
  }
  if (array.environmentName !== 'alignedat' || array.colCount < 4) return false;
  const col = array.colCount - 1;
  let reference: readonly Atom[] | undefined;
  let referenceSource: string | undefined;
  let oldText = '';
  let replacementStyle: Readonly<Style> = {};
  for (let r = 0; r < array.rowCount; r++) {
    if (array.getCell(r, col - 1)!.some((a) => a.type !== 'first'))
      return false;
    const annotation = literalCommentTail(array.getCell(r, col)!);
    if (
      r !== row &&
      annotation?.separator === 1 &&
      annotation.comment.slice(1).some((a) => a.mode !== 'text')
    )
      continue;
    const atoms = array.getCell(r, col)!.filter((a) => a.type !== 'first');
    let prefixLength = 0;
    while (atoms[prefixLength]?.type === 'spacing') prefixLength++;
    const content = atoms.slice(prefixLength);
    if (
      content.some(
        (a) =>
          (a.type !== 'text' && a.type !== 'mord') ||
          a.mode !== 'text' ||
          a.children.length > 0 ||
          (a.args?.length ?? 0) > 0
      )
    )
      return false;
    const value = content.map((a) => a.value ?? '').join('');
    if (r === row) {
      oldText = value;
      replacementStyle = content[0]?.style ?? {};
      if (
        text.length > 0 &&
        content.some(
          (a) => JSON.stringify(a.style) !== JSON.stringify(replacementStyle)
        )
      )
        return false;
    }
    if (value) {
      const prefix = atoms.slice(0, prefixLength),
        source = Atom.serialize(prefix, { defaultMode: 'math' });
      if (referenceSource !== undefined && source !== referenceSource)
        return false;
      reference = prefix;
      referenceSource = source;
    }
  }
  if (oldText === text) return false;
  const prefix = reference
    ? reference.map((a) => fromJson(structuredClone(a.toJson())))
    : [new SpacingAtom({ command: '\\qquad', mode: 'math' })];
  const content = text
    ? [
        ...prefix,
        ...Array.from(
          text,
          (ch) => new TextAtom(ch === ' ' ? '\\ ' : '', ch, replacementStyle)
        ),
      ]
    : [];
  return runAlignmentEdit(
    model,
    () => {
      array.setCell(row, col, content);
      const cell = array.getCell(row, col)!;
      model.mode = text ? 'text' : 'math';
      model.position = model.offsetOf(cell[cell.length - 1]);
    },
    text ? 'insertText' : 'deleteContent',
    text
  );
}

// Row commands and their undo policy must agree about who owns the edit.
function structuralArray(model: _Model): ArrayAtom | undefined {
  const array = model.parentEnvironment;
  // The explicit commands own history independently of contextual keys.
  return array &&
    (array.isRootPropositionStack ||
      array.environmentName === 'alignedat' ||
      isMatrixEnvironment(array.environmentName))
    ? array
    : undefined;
}

// The insert API and column commands share a single structural transaction.
export function insertArrayCell(
  model: _Model,
  kind: 'row' | 'column'
): boolean {
  if (!continuationSelectionEditable(model)) return false;
  return kind === 'column' ? addColumnAfter(model) : addRowAfter(model);
}

export function addRowAfter(model: _Model): boolean {
  if (!canEditArray(model, model.parentEnvironment)) return false;
  const array = structuralArray(model);
  if (array?.isRootPropositionStack) return editRootRow(model, 'after');
  if (array) return editAlignedat(model, 'row-after');
  return (
    canInsertRow(model) &&
    runAlignmentEdit(model, () => insertNativeRow(model), 'insertText')
  );
}

function canInsertRow(model: _Model): boolean {
  // Only add a row if the current position is in the top level of a cell
  // or at the top level of the root (in which case we'll convert to a `lines` environment)
  const cursor = model.at(model.position);
  if (
    !isCellBranch(cursor.parentBranch) &&
    cursor.parent !== model.root &&
    model.root.type !== 'root'
  ) {
    model.announce('plonk');
    return false;
  }

  return true;
}

function insertNativeRow(model: _Model): void {
  // If in multiline mode, split the current line
  if (model.parentEnvironment?.isMultiline) {
    // If there's a selection, delete it
    if (!model.selectionIsCollapsed) model.deleteAtoms(range(model.selection));

    // Get content before/after the cursor
    const [first, last] = cellSiblings(model)!;
    const after = model.extractAtoms([model.position, model.offsetOf(last)]);
    const before = model.extractAtoms([model.offsetOf(first), model.position]);

    const array = first.parent as ArrayAtom;
    const [row, col] = first.parentBranch as [number, number];

    array.setCell(row, col, before);

    // Add row after the current row
    addCell(model, 'after row');

    // Set row following cell
    array.setCell(row + 1, col, after);

    model.position = model.offsetOf(array.getCell(row + 1, col)![0]);
  } else addCell(model, 'after row');
}

export function addRowBefore(model: _Model): boolean {
  if (!canEditArray(model, model.parentEnvironment)) return false;
  const array = structuralArray(model);
  if (array?.isRootPropositionStack) return editRootRow(model, 'before');
  if (array) return editAlignedat(model, 'row-before');
  return runAlignmentEdit(
    model,
    () => addCell(model, 'before row'),
    'insertText'
  );
}

function editColumn(
  model: _Model,
  operation: 'before' | 'after' | 'remove'
): boolean {
  if (!canEditArray(model, model.parentEnvironment)) return false;
  const array = model.parentEnvironment;
  if (array?.isRootPropositionStack || array?.environmentName === 'alignedat')
    return false;
  if (operation === 'remove') {
    if (!array || array.colCount <= array.minColumns) return false;
    return runAlignmentEdit(
      model,
      () => removeCell(model, 'column'),
      'deleteContent'
    );
  }
  if (array && array.colCount >= array.maxColumns) return false;
  return runAlignmentEdit(
    model,
    () =>
      addCell(model, operation === 'after' ? 'after column' : 'before column'),
    'insertText'
  );
}

export function addColumnAfter(model: _Model): boolean {
  return editColumn(model, 'after');
}

export function addColumnBefore(model: _Model): boolean {
  return editColumn(model, 'before');
}

export function setEnvironment(
  model: _Model,
  environment: TabularEnvironment
): boolean {
  const atom = model.at(model.position);
  const array = atom instanceof ArrayAtom ? atom : model.parentEnvironment;
  if (
    !array ||
    !canEditArray(model, array) ||
    array.environmentName === environment ||
    array.environmentName === 'alignedat' ||
    array.rowLines.length ||
    array.colFormat.some((format) => 'separator' in format) ||
    (!isMatrixEnvironment(environment) &&
      !isCasesEnvironment(environment) &&
      !['smallmatrix', 'smallmatrix*', 'gathered', 'split', 'aligned'].includes(
        environment
      ))
  )
    return false;

  // Ask the native environment factory for the target layout, without
  // reparenting any authored atoms or letting it wrap excess columns.
  const layout = makeEnvironment(
    environment,
    [Array.from({ length: array.colCount }, () => [])],
    [],
    [],
    model.mathfield.options.maxMatrixCols
  );
  if (layout.colCount !== array.colCount || layout.rowCount !== 1) return false;
  return runAlignmentEdit(
    model,
    () => {
      array.environmentName = environment;
      array.leftDelim = layout.leftDelim;
      array.rightDelim = layout.rightDelim;
      array.colFormat = layout.colFormat;
      array.minColumns = layout.minColumns;
      array.arraystretch = layout.arraystretch;
      array.arraycolsep = layout.arraycolsep;
      array.mathstyleName = layout.mathstyleName;
      array.colSeparationType = layout.colSeparationType;
      array.isDirty = true;
    },
    null
  );
}

/**
 * Internal primitive to remove a column/row in a matrix
 */
function removeCell(model: _Model, where: 'row' | 'column'): void {
  // This command is only applicable if we're in an ArrayAtom
  let atom = model.at(model.position);

  while (
    atom &&
    !(Array.isArray(atom.parentBranch) && atom.parent instanceof ArrayAtom)
  )
    atom = atom.parent!;

  if (Array.isArray(atom?.parentBranch) && atom?.parent instanceof ArrayAtom) {
    const arrayAtom = atom.parent;
    const treeBranch = atom.parentBranch;
    let pos: number | undefined;
    switch (where) {
      case 'row':
        if (arrayAtom.rowCount > 1) {
          arrayAtom.removeRow(treeBranch[0]);
          const cell = arrayAtom.getCell(
            Math.max(0, treeBranch[0] - 1),
            treeBranch[1]
          )!;
          pos = model.offsetOf(cell[cell.length - 1]);
        }
        break;

      case 'column':
        if (arrayAtom.colCount > arrayAtom.minColumns) {
          arrayAtom.removeColumn(treeBranch[1]);
          const cell = arrayAtom.getCell(
            treeBranch[0],
            Math.max(0, treeBranch[1] - 1)
          )!;
          pos = model.offsetOf(cell[cell.length - 1]);
        }
        break;
    }
    if (pos !== undefined) setStructuralPosition(model, pos);
  }
}

export function removeRow(model: _Model): boolean {
  if (!canEditArray(model, model.parentEnvironment)) return false;
  const array = structuralArray(model);
  if (array?.isRootPropositionStack) return editRootRow(model, 'remove');
  if (array) return editAlignedat(model, 'row-remove');
  const parent = model.parentEnvironment;
  if (!parent || parent.rowCount <= parent.minRows) return false;
  return runAlignmentEdit(
    model,
    () => removeCell(model, 'row'),
    'deleteContent'
  );
}

export function removeColumn(model: _Model): boolean {
  return editColumn(model, 'remove');
}

// TeX arrays declare editable block boundaries independently of cell math.
function toggleArraySeparator(
  model: _Model,
  direction: 'row' | 'column'
): boolean {
  const location = currentArrayCell(model);
  if (
    !location ||
    !model.selectionIsCollapsed ||
    model.mode !== 'math' ||
    !continuationSelectionEditable(model)
  )
    return false;
  const [array, row, col] = location;
  if (
    array.environmentName !== 'array' ||
    model.at(model.position).parent !== array
  )
    return false;
  if (direction === 'row') {
    const index = row + 1;
    if (index >= array.rowCount) return false;
    return runAlignmentEdit(
      model,
      () => {
        array.rowLines = array.rowLines.includes(index)
          ? array.rowLines.filter((i) => i !== index)
          : [...array.rowLines, index].sort((a, b) => a - b);
        array.isDirty = true;
      },
      'insertText'
    );
  }
  if (direction !== 'column' || col + 1 >= array.colCount) return false;
  const columns = [...array.colFormat];
  let n = 0;
  const i = columns.findIndex((c) => 'align' in c && n++ === col) + 1;
  if (!i || !columns[i]) return false;
  if ('separator' in columns[i]) columns.splice(i, 1);
  else if ('align' in columns[i]) columns.splice(i, 0, { separator: 'solid' });
  else return false;
  return runAlignmentEdit(
    model,
    () => {
      array.colFormat = columns;
      array.isDirty = true;
    },
    'insertText'
  );
}

registerCommand(
  {
    leaveRowComment,
    moveToNextAlignmentGroup: (model: _Model) =>
      moveAlignmentGroup(model, 'next'),
    moveToPreviousAlignmentGroup: (model: _Model) =>
      moveAlignmentGroup(model, 'previous'),
  },
  { target: 'model', changeSelection: true }
);

registerCommand(
  {
    toggleArraySeparator,
    addColumnPairBefore,
    addColumnPairAfter,
    removeColumnPair,
    clearArrayCell,
    setRowComment,
    enterRowComment,
    removeEmptyRowComment,
    continueRowComment,
    continueAlignedRow,
    splitAlignedRow,
    backspaceRowBoundary: backspaceAlignedRow,
    backspaceAlignedRow: (model: _Model) =>
      !!generatedRowPosition(model, 'edit-prefix') &&
      backspaceAlignedRow(model),
    deleteAlignedBoundary,
    replaceAlignedPrefix,
    moveAlignedContinuation,
    centerAlignedContinuation,
    addRowAfter,
    addColumnAfter,
    addRowBefore,
    addColumnBefore,
    removeRow,
    removeColumn,
    setEnvironment,
  },
  {
    target: 'model',
    canUndo: true,
    changeContent: true,
    changeSelection: true,
    recordsCommittedState: (_model, selector) => {
      if (
        selector === 'deleteAlignedBoundary' ||
        /^addColumnPair(Before|After)$/.test(selector)
      )
        return true;
      return /^add(Row|Column)(Before|After)$/.test(selector);
    },
  }
);

function placeholderCell() {
  return [new PlaceholderAtom()];
}
