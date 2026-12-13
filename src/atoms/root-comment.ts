import type { Atom } from '../core/atom-class';
import type { ArrayAtom } from './array';

export type RootRowComment = {
  separator: number;
  textStart: number;
  math: readonly Atom[];
  comment: readonly Atom[];
};

/** A final explicit text zone after qquad in one actual centered root cell.
 * Nothing is inferred from mathematical symbols or serialized strings.
 */
export function rootRowComment(
  array: ArrayAtom,
  cell: readonly Atom[]
): RootRowComment | undefined {
  if (
    !array.isCenteredPropositionStack ||
    array.parent?.body?.filter((a) => a.type !== 'first').length !== 1
  )
    return undefined;
  return literalCommentTail(cell);
}

/** Explicit literal annotation after an unstructured outer mathematical root.
 * A chosen root stack keeps its own row roles; do not attach an outer tail to it.
 */
export function rawRootComment(root: Atom): RootRowComment | undefined {
  if (root.type !== 'root' || root.parent || root.mode !== 'math')
    return undefined;
  const tail = literalCommentTail(root.body ?? []);
  return tail &&
    !tail.math.some(
      (a) =>
        a.type !== 'first' &&
        (a.mode !== 'math' ||
          (a.type === 'array' &&
            ((a as ArrayAtom).isRootPropositionStack ||
              (a as ArrayAtom).environmentName === 'alignedat')))
    )
    ? tail
    : undefined;
}

// A derived role witness only; native revisions invalidate it on any edit.
const lastPairRole = new WeakMap<
  ArrayAtom,
  { revision: number; math: boolean }
>();
function hasLastPairMath(array: ArrayAtom): boolean {
  const cached = lastPairRole.get(array);
  if (cached?.revision === array.changeCounter) return cached.math;
  const math = array.rows.some(
    (row) =>
      row[6]!.some((a) => a.type !== 'first') || !isRowCommentCell(row[7]!)
  );
  lastPairRole.set(array, { revision: array.changeCounter, math });
  return math;
}

/** A final explicit annotation in the last mathematical cell at the admitted
 * four-pair boundary. It consumes no additional mathematical columns.
 */
export function lastMathCellComment(
  array: ArrayAtom,
  cell: readonly Atom[]
): RootRowComment | undefined {
  const first = cell[0],
    branch = first?.parentBranch;
  if (
    array.environmentName !== 'alignedat' ||
    array.colCount !== 8 ||
    first?.parent !== array ||
    !Array.isArray(branch) ||
    branch[1] !== 7
  )
    return undefined;
  const tail = literalCommentTail(cell);
  return tail &&
    (tail.math.length > 1
      ? tail.math[1].mode === 'math'
      : hasLastPairMath(array))
    ? tail
    : undefined;
}

export function inlineRowComment(
  array: ArrayAtom,
  cell: readonly Atom[]
): RootRowComment | undefined {
  return rootRowComment(array, cell) ?? lastMathCellComment(array, cell);
}

function isTextMember(a: Atom): boolean {
  return (
    (a.type === 'text' || a.type === 'mord') &&
    a.mode === 'text' &&
    typeof a.value === 'string' &&
    !a.children.length &&
    !a.args?.length
  );
}

/** Native mode changes leave adjacent math and text atoms. Only a text run
 * opened by the explicit annotation separator owns subsequent inline math.
 * A math expression containing text (e.g. units) remains ordinary math.
 */
export function literalCommentTail(
  cell: readonly Atom[]
): RootRowComment | undefined {
  const separator = cell.findIndex(
    (a, i) =>
      i > 0 &&
      a.type === 'spacing' &&
      a.command === '\\qquad' &&
      a.mode === 'math' &&
      !a.children.length &&
      i + 1 < cell.length &&
      isTextMember(cell[i + 1])
  );
  if (separator < 0) return undefined;
  const comment = cell.slice(separator);
  if (!comment.every((a) => a.mode === 'math' || isTextMember(a)))
    return undefined;
  return {
    separator,
    textStart: separator + 1,
    math: cell.slice(0, separator),
    comment,
  };
}

/** A dedicated comment cell can be empty, text-only, or an explicitly
 * separated annotation containing math. Never claim an authored math prefix.
 */
export function isRowCommentCell(cell: readonly Atom[]): boolean {
  return (
    cell.every(
      (a) => a.type === 'first' || a.type === 'spacing' || isTextMember(a)
    ) || literalCommentTail(cell)?.separator === 1
  );
}

export function rootMathEnd(array: ArrayAtom): number {
  const n = array.colCount;
  if (n < 4) return n;
  const text = array.rows.some((row) =>
    row[n - 1]!.some((a) => a.mode === 'text')
  );
  return text &&
    array.rows.every(
      (row) =>
        row[n - 2]!.every((a) => a.type === 'first') &&
        isRowCommentCell(row[n - 1]!)
    )
    ? n - 2
    : n;
}
/** Dedicated final text pair only. Unknown/mixed cells are never relabeled. */
export function commentPair(array: ArrayAtom): number | undefined {
  return array.environmentName === 'alignedat' &&
    rootMathEnd(array) === array.colCount - 2
    ? array.colCount - 1
    : undefined;
}
