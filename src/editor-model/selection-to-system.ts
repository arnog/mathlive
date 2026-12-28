import { makeEnvironment } from '../latex-commands/environments';
import { runAlignmentEdit } from './array';
import { completeRelation } from './continuation-grammar';
import type { _Model } from './model-private';
import { selectedRows } from './row-navigation';

/** Only whole, unannotated equations. Preserve explicit multi-axis layouts. */
function systemSelection(model: _Model) {
  const selection = selectedRows(model);
  if (
    !selection ||
    model.mode !== 'math' ||
    model.mathfield.isSelectionEditable === false
  )
    return undefined;
  const { array, first, last } = selection;
  if (
    first === last ||
    array.colCount > 2 ||
    array.rowLines.some((line) => line > first && line <= last) ||
    array.generatedContinuation ||
    array.superscript ||
    array.subscript
  )
    return undefined;
  const equations = array.rows
    .slice(first, last + 1)
    .map((cells) => cells.flatMap((cell) => cell!.slice(1)));
  if (!equations.every((parts) => completeRelation(parts))) return undefined;
  return { ...selection, equations };
}

export function canConvertToCases(model: _Model): boolean {
  return !!systemSelection(model);
}

export function convertToCases(model: _Model): boolean {
  const selection = systemSelection(model);
  if (!selection) return false;
  const { array, first, last, equations } = selection;
  return runAlignmentEdit(
    model,
    () => {
      const gaps = array.rowGaps;
      const whole = first === 0 && last === array.rowCount - 1;
      // Detach before the system constructor assigns new parent branches.
      if (!whole) {
        for (let r = last; r > first; r--) array.removeRow(r);
        for (let c = 0; c < array.colCount; c++) array.setCell(first, c, []);
        array.rowGaps = [...gaps.slice(0, first), ...gaps.slice(last)];
      }
      const system = makeEnvironment(
        'cases',
        equations.map((atoms) => [atoms]),
        gaps.slice(first, last)
      );
      if (whole) {
        const parent = array.parent!;
        system.style = { ...array.style };
        parent.addChildBefore(system, array);
        parent.removeChild(array);
      } else array.setCell(first, 0, [system]);
      model.position = model.offsetOf(system);
    },
    'insertText'
  );
}
