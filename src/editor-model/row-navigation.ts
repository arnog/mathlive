import {
  isMatrixEnvironment,
  isCasesEnvironment,
} from '../latex-commands/environment-types';
import { ArrayAtom } from '../atoms/array';
import {
  inlineRowComment,
  rawRootComment,
  commentPair,
} from '../atoms/root-comment';
import { isCellBranch, type Atom } from '../core/atom-class';
import { isSystemFence } from './continuation-grammar';
import type { _Model } from './model-private';

/** Direct row boundaries only. A nested input keeps its native navigation. */
export function currentRow(
  model: _Model
): { array: ArrayAtom; row: number; col: number } | undefined {
  if (
    !model.mathfield.options?.experimentalRowContinuation ||
    model.mathfield.hasEditablePrompts ||
    model.mode === 'latex' ||
    model.selectionIsPlaceholder
  )
    return undefined;
  const { parent, parentBranch } = model.at(model.position);
  if (!(parent instanceof ArrayAtom) || !isCellBranch(parentBranch))
    return undefined;
  if (
    !parent.isRootPropositionStack &&
    !(
      parent.environmentName === 'alignedat' &&
      (parent.parent === model.root ||
        (parent.parent instanceof ArrayAtom &&
          parent.parent.isRootPropositionStack))
    )
  )
    return undefined;
  return { array: parent, row: parentBranch[0], col: parentBranch[1] };
}

function mathCells(
  array: ArrayAtom,
  row: number
): readonly (readonly Atom[])[] {
  return array.rows[row].map((cell, col) => {
    if (col !== array.colCount - 1) return cell!;
    const inline = inlineRowComment(array, cell!);
    if (inline) return inline.math;
    return commentPair(array) === col ? [] : cell!;
  });
}

function fencedArray(atom: Atom | undefined): ArrayAtom | undefined {
  const body = atom?.type === 'leftright' ? atom.body : undefined;
  if (
    body?.length === 2 &&
    body[1] instanceof ArrayAtom &&
    body[1].environmentName === 'array'
  )
    return body[1];
  return undefined;
}

// An augmented matrix has two extra TeX positions just inside its fences.
export function isMatrixFencePosition(atom: Atom): boolean {
  const inner = fencedArray(atom.parent);
  return !!inner && (atom.type === 'first' || atom === inner);
}

function gridKind(grid: ArrayAtom): 'matrix' | 'system' | undefined {
  if (isCasesEnvironment(grid.environmentName)) return 'system';
  if (isMatrixEnvironment(grid.environmentName)) return 'matrix';
  if (fencedArray(grid.parent) === grid)
    return isSystemFence(grid.parent) ? 'system' : 'matrix';
  return undefined;
}

// At a matrix edge, continue in the adjacent derivation step. Never climb
// through a fraction, another matrix, or an arbitrary expression.
export function adjacentStep(
  model: _Model,
  delta: -1 | 1
): readonly Atom[] | undefined {
  if (
    !model.mathfield.options?.experimentalRowContinuation ||
    model.mathfield.hasEditablePrompts ||
    model.mode !== 'math'
  )
    return undefined;
  const { parent, parentBranch } = model.at(model.position);
  if (!(parent instanceof ArrayAtom) || !isCellBranch(parentBranch))
    return undefined;
  const kind = gridKind(parent);
  if (!kind) return undefined;
  if (delta < 0 ? parentBranch[0] > 0 : parentBranch[0] < parent.rowCount - 1)
    return undefined;
  let owner: Atom =
    parent.environmentName === 'array' ? parent.parent! : parent;
  while (
    owner.parent instanceof ArrayAtom &&
    isCellBranch(owner.parentBranch)
  ) {
    const layout = owner.parent;
    if (
      !layout.isRootPropositionStack &&
      layout.environmentName !== 'alignedat'
    )
      return undefined;
    const [row, col] = owner.parentBranch;
    const next = row + delta;
    if (next >= 0 && next < layout.rowCount) {
      const targets = verticalTargets(model, layout, next, col);
      // After a first-operator break the adjacent row can contain the
      // whole aligned chain. Enter only its near edge, never descend into
      // arbitrary operands or annotations.
      const operands = targets.flatMap((atom) =>
        layout.isRootPropositionStack &&
        atom instanceof ArrayAtom &&
        atom.environmentName === 'alignedat'
          ? mathCells(atom, delta > 0 ? 0 : atom.rowCount - 1).flat()
          : [atom]
      );
      const cells = operands.flatMap((atom) => {
        const grid =
          fencedArray(atom) ?? (atom instanceof ArrayAtom ? atom : undefined);
        if (!grid || grid.operationTarget || gridKind(grid) !== kind) return [];
        return (
          grid.getCell(
            delta > 0 ? 0 : grid.rowCount - 1,
            Math.min(parentBranch[1], grid.colCount - 1)
          ) ?? []
        );
      });
      return cells.length ? cells : targets;
    }
    owner = layout;
  }
  return undefined;
}

/** Prefer the same axis. If absent, compare visible math across the row. */
export function verticalTargets(
  model: _Model,
  array: ArrayAtom,
  row: number,
  col: number
): readonly Atom[] {
  const cell = array.getCell(row, col)!;
  if (cell.length > 1 || currentRow(model)?.array !== array) return cell;
  const visible = mathCells(array, row).filter((c) => c.length > 1);
  return visible.length ? visible.flat() : cell;
}

export function rowEdge(model: _Model, edge: 'start' | 'end'): number {
  const context = currentRow(model);
  const start = edge === 'start';
  if (!context) {
    if (
      !start &&
      model.mathfield.options?.experimentalRowContinuation &&
      model.at(model.position).parent === model.root &&
      model.mode === 'math'
    ) {
      const comment = rawRootComment(model.root);
      if (comment) return model.offsetOf(comment.math[comment.math.length - 1]);
    }
    return start ? 0 : model.lastOffset;
  }
  const { array, row } = context;
  const cells = mathCells(array, row).filter((cell) => cell.length > 1);
  if (!cells.length) return model.offsetOf(array.getCell(row, 0)![0]);
  const last = cells[cells.length - 1];
  return model.offsetOf(start ? cells[0][0] : last[last.length - 1]);
}

function rowBounds(array: ArrayAtom, row: number) {
  const last = array.getCell(row, array.colCount - 1)!;
  return { start: array.getCell(row, 0)![0], end: last[last.length - 1] };
}

export function selectRow(model: _Model): boolean {
  const context = currentRow(model);
  if (!context) return false;
  const { start, end } = rowBounds(context.array, context.row);
  return model.setSelection(model.offsetOf(start), model.offsetOf(end));
}

/** The complete native range includes authored blanks and the annotation. */
export function selectedRows(
  model: _Model
): { array: ArrayAtom; first: number; last: number } | undefined {
  if (model.selectionIsCollapsed || model.selection.ranges.length !== 1)
    return undefined;
  const context = currentRow(model);
  if (!context) return undefined;
  const { array } = context;
  const [a, b] = model.selection.ranges[0].map((pos) => model.at(pos));
  if (
    a.parent !== array ||
    b.parent !== array ||
    !isCellBranch(a.parentBranch) ||
    !isCellBranch(b.parentBranch)
  )
    return undefined;
  const first = a.parentBranch[0],
    last = b.parentBranch[0];
  return a === rowBounds(array, first).start && b === rowBounds(array, last).end
    ? { array, first, last }
    : undefined;
}

export function extendSelectedRows(model: _Model, delta: -1 | 1): boolean {
  let selection = selectedRows(model);
  if (!selection) {
    // Home and Shift+End omit outer blanks and the row's annotation.
    const context = currentRow(model);
    const [start, end] = model.selection.ranges[0];
    if (
      !context ||
      model.selectionIsCollapsed ||
      model.selection.ranges.length !== 1 ||
      start !== rowEdge(model, 'start') ||
      end !== rowEdge(model, 'end')
    )
      return false;
    selection = { array: context.array, first: context.row, last: context.row };
  }
  const { array, first, last } = selection;
  const backward = model.selection.direction === 'backward';
  const anchor = backward ? last : first;
  const focus = (backward ? first : last) + delta;
  if (focus < 0 || focus >= array.rowCount) return true;
  const lower = rowBounds(array, Math.min(anchor, focus)).start;
  const upper = rowBounds(array, Math.max(anchor, focus)).end;
  return model.setSelection({
    ranges: [[model.offsetOf(lower), model.offsetOf(upper)]],
    direction: focus < anchor ? 'backward' : 'forward',
  });
}
