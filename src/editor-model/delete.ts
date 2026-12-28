import type { ContentChangeType } from '../public/options';

import { LeftRightAtom } from '../atoms/leftright';
import { Atom, isCellBranch } from '../core/atom';
import { _Model } from './model-private';
import { range } from './selection-utils';
import { MathfieldElement } from 'public/mathfield-element';
import type { Branch } from 'core/types';
import type { Range } from 'public/core-types';
import { ArrayAtom } from 'atoms/array';
import { TextAtom } from '../atoms/text';
import {
  literalRowCommentAtoms,
  runAlignmentEdit,
  canRemoveEmptyRowComment,
  removeEmptyRowComment,
} from './array';

// import {
//     arrayFirstCellByRow,
//     arrayColRow,
//     arrayAdjustRow,
//     arrayIndex,
//     arrayJoinColumns,
//     arrayRemoveRow,
//     arrayColumnCellCount,
//     arrayRemoveColumn,
//     arrayJoinRows,
// } from './model-array';

// function deleteFirstSiblingInArray(model: ModelPrivate): boolean {
//     const contentWasChanging = model.suppressChangeNotifications;
//     model.suppressChangeNotifications = true;
//     const array = model.parent.array;
//     if (arrayFirstCellByRow(array) === model.relation) {
//         // (1) First cell:
//         // delete array, replace it with linearized content
//         const atoms = arrayJoinRows(array);
//         model.path.pop();
//         model.siblings().splice(model.anchorOffset(), 1, ...atoms);
//         model._iter = null;
//         setSelectionOffset(model, model.anchorOffset() - 1, atoms.length);
//     } else {
//         const colRow = arrayColRow(array, model.relation);
//         if (colRow.col === 0) {
//             // (2) First (non-empty) column (but not first row):

//             // Move to the end of the last cell of the previous row
//             const dest = arrayAdjustRow(array, colRow, -1);
//             dest.col = array[dest.row].length - 1;

//             model.path[model.path.length - 1].relation = ('cell' +
//                 arrayIndex(array, dest)) as Relation;
//             const destLength = array[dest.row][dest.col].length;

//             // (2.1) Linearize it and merge it with last cell of previous row
//             // (note that atoms could be empty if there are no non-empty
//             // cells left in the row)
//             const atoms = arrayJoinColumns(array[colRow.row]);
//             array[dest.row][dest.col] = array[dest.row][dest.col].concat(atoms);
//             setSelectionOffset(model, destLength - 1, atoms.length);

//             // (2.2) Remove row
//             arrayRemoveRow(array, colRow.row);
//         } else {
//             // (3) Non-first column
//             // (3.1) If column is empty, remove it
//             if (arrayColumnCellCount(array, colRow.col) === 0) {
//                 arrayRemoveColumn(array, colRow.col);
//                 colRow.col -= 1;
//                 model.path[model.path.length - 1].relation = ('cell' +
//                     arrayIndex(array, colRow)) as Relation;
//                 const destCell = array[colRow.row][colRow.col];
//                 setSelectionOffset(model, destCell.length - 1, 0);
//             }
//             // (3.2) merge cell with cell in previous column
//         }
//     }

//     // Dispatch notifications
//     model.suppressChangeNotifications = contentWasChanging;
//     selectionDidChange(model);
//     contentDidChange(model);
//     return true;
// }

/**
 * Handle special cases when deleting an atom with a collapsed selection as
 * per the list below:
 * - deleting an empty numerator: demote fraction
 * - forward-deleting a square root: demote it
 * - delete last atom inside a square root: delete the square root
 * - delete last atom in a subsup: delete the subsup
 * - etc...
 *
 * See `deleteRange()` for when the selection is not collapsed.
 *
 * Note that `onDelete` may be called twice: once on the atom being deleted
 * directly (in this case `branch` is `undefined`) and a second time
 * on the parent if the atom was the first/last (in which case `branch` indicate
 * which branch the atom was in).
 *
 *
 * @param branch: if deleting inside an atom, the branch being deleted
 * (always the last atom of the branch). If `undefined`, the atom
 * itself is about to be deleted.
 *
 * @return `true` if handled
 */
function onDelete(
  model: _Model,
  direction: 'forward' | 'backward',
  atom: Atom,
  branch?: Branch
): boolean {
  const parent = atom.parent;

  //
  //  multiline environment
  // (`\displaylines`, `multline`, `split`, `gather`, etc...)
  //

  if (isCellBranch(branch) && atom instanceof ArrayAtom && atom.isMultiline) {
    // The branch indicates the cell we're in. This is a simple delete/backspace.
    if (deleteRow(model, atom, branch[0], direction)) return true;
  }

  //
  // 'leftright': \left\right
  //
  if (parent && atom instanceof LeftRightAtom) {
    const atStart =
      (!branch && direction === 'forward') ||
      (branch === 'body' && direction === 'backward');
    let pos = atStart
      ? model.offsetOf(atom.firstChild)
      : model.offsetOf(atom.lastChild);

    if (atStart) {
      if (atom.rightDelim !== '?' && atom.rightDelim !== '.') {
        atom.leftDelim = '.';
        atom.isDirty = true;
      } else {
        // Hoist body
        parent.addChildrenAfter(atom.removeBranch('body'), atom);
        parent.removeChild(atom);
        // decrement position
        pos--;
      }
    } else {
      if (atom.leftDelim !== '?' && atom.leftDelim !== '.') {
        atom.rightDelim = '.';
        atom.isDirty = true;
      } else {
        // Hoist body
        parent.addChildrenAfter(atom.removeBranch('body'), atom);
        parent.removeChild(atom);
        // decrement position
        pos--;
      }
    }

    model.position = pos;
    return true;
  }

  //
  // 'surd': square root
  //
  if (parent && atom.type === 'surd') {
    if (
      (direction === 'forward' && !branch) ||
      (direction === 'backward' && branch === 'body')
    ) {
      // Before fwd or body 1st bwd: Demote body
      const pos = atom.leftSibling;
      if (atom.hasChildren)
        parent.addChildrenAfter(atom.removeBranch('body'), atom);

      parent.removeChild(atom);
      model.position = model.offsetOf(pos);
    } else if (direction === 'forward' && branch === 'body') {
      // Body last fwd: move to after
      model.position = model.offsetOf(atom);
    } else if (!branch && direction === 'backward') {
      // After bwd: move to last of body
      if (atom.hasChildren) model.position = model.offsetOf(atom.lastChild);
      else {
        model.position = Math.max(0, model.offsetOf(atom) - 1);
        parent.removeChild(atom);
      }
    } else if (branch === 'above') {
      if (atom.hasEmptyBranch('above')) atom.removeBranch('above');

      if (direction === 'backward') {
        // Above 1st
        model.position = model.offsetOf(atom.leftSibling);
      } else {
        // Above last
        model.position = model.offsetOf(atom.body![0]);
      }
    }

    return true;
  }

  //
  // 'box': \boxed, \fbox 'enclose': \cancel
  //
  if (parent && (atom.type === 'box' || atom.type === 'enclose')) {
    const pos =
      (branch && direction === 'backward') ||
      (!branch && direction === 'forward')
        ? atom.leftSibling
        : atom.lastChild;
    parent.addChildrenAfter(atom.removeBranch('body'), atom);
    parent.removeChild(atom);
    model.position = model.offsetOf(pos);
    return true;
  }

  //
  // 'genfrac': \frac, \choose, etc...
  //

  if (atom.type === 'genfrac' || atom.type === 'overunder') {
    if (!branch) {
      // After or before atom
      if (atom.type === 'overunder' && atom.hasEmptyBranch('body'))
        return false;
      if (
        atom.type === 'genfrac' &&
        atom.hasEmptyBranch('below') &&
        atom.hasEmptyBranch('above')
      )
        return false;
      model.position = model.offsetOf(
        direction === 'forward' ? atom.firstChild : atom.lastChild
      );
      return true;
    }

    const firstBranch =
      MathfieldElement.fractionNavigationOrder === 'numerator-denominator'
        ? 'above'
        : 'below';
    const secondBranch = firstBranch === 'above' ? 'below' : 'above';

    if (
      parent &&
      ((direction === 'forward' && branch === firstBranch) ||
        (direction === 'backward' && branch === secondBranch))
    ) {
      // Above last or below first: hoist
      const first = atom.removeBranch(firstBranch);
      const second = atom.removeBranch(secondBranch);

      parent.addChildrenAfter([...first, ...second], atom);
      parent.removeChild(atom);
      model.position = model.offsetOf(
        first.length > 0 ? first[first.length - 1] : second[0]
      );
      return true;
    }

    if (direction === 'backward')
      model.position = model.offsetOf(atom.leftSibling);
    else model.position = model.offsetOf(atom);

    return true;
  }

  if (
    atom.type === 'extensible-symbol' ||
    atom.type === 'subsup' ||
    atom.type === 'operator'
  ) {
    //
    // Extensible operator: \sum, \int, etc...
    // Regular operator: \lim, \sin, etc...
    // Superscript/subscript carrier
    //
    if (!branch && direction === 'forward') return false;
    if (!branch) {
      if (atom.subscript || atom.superscript) {
        const pos: Atom | undefined =
          direction === 'forward'
            ? (atom.subscript?.[0] ?? atom.superscript?.[0])
            : (atom.superscript?.[0].lastSibling ??
              atom.subscript?.[0].lastSibling);
        if (pos) model.position = model.offsetOf(pos);
        return true;
      }

      return false;
    }

    if (!atom.hasChildren && atom.type === 'subsup') {
      // We've removed the last branch of a subsup
      const pos =
        direction === 'forward'
          ? model.offsetOf(atom)
          : Math.max(0, model.offsetOf(atom) - 1);
      atom.parent!.removeChild(atom);
      model.position = pos;
      return true;
    }

    // Check if branch is empty and handle removal before navigation
    if (branch && atom.hasEmptyBranch(branch)) {
      atom.removeBranch(branch);
      if (atom.type === 'subsup' && !atom.subscript && !atom.superscript) {
        // We've removed the last branch of a subsup
        const pos =
          direction === 'forward'
            ? model.offsetOf(atom)
            : Math.max(0, model.offsetOf(atom) - 1);
        atom.parent!.removeChild(atom);
        model.position = pos;
        return true;
      }
      // Branch was removed, navigate out. The subscript is before the
      // superscript in the navigation order.
      if (branch === 'subscript' && direction === 'backward')
        model.position = model.offsetOf(atom.firstChild) - 1;
      else if (branch === 'superscript' && direction === 'backward') {
        if (atom.subscript)
          model.position = model.offsetOf(atom.subscript[0].lastSibling);
        else model.position = model.offsetOf(atom.firstChild) - 1;
      } else model.position = model.offsetOf(atom);

      return true;
    }

    // Branch is not empty, handle navigation within branches. The subscript
    // is before the superscript in the navigation order.
    if (branch === 'subscript') {
      if (direction === 'backward') {
        // Subscript first: move to before
        const pos = model.offsetOf(atom.firstChild) - 1;
        console.assert(pos >= 0);
        model.position = pos;
      } else if (atom.superscript)
        model.position = model.offsetOf(atom.superscript[0]);
      else model.position = model.offsetOf(atom);
    } else if (branch === 'superscript') {
      if (direction === 'backward' && atom.subscript) {
        // Superscript first: move to subscript end
        model.position = model.offsetOf(atom.subscript[0].lastSibling);
      } else if (direction === 'backward') {
        // Superscript first: move to before
        model.position = model.offsetOf(atom.firstChild) - 1;
      } else {
        // Superscript last: move after
        model.position = model.offsetOf(atom);
      }
    }

    return true;
  }

  if (parent?.type === 'genfrac' && !branch && atom.type !== 'first') {
    let pos = model.offsetOf(atom.leftSibling);
    parent.removeChild(atom);
    if (parent.hasEmptyBranch('above') && parent.hasEmptyBranch('below')) {
      // The last numerator or denominator of a fraction has been deleted:
      // delete the fraction
      pos = model.offsetOf(parent.leftSibling);
      parent.parent!.removeChild(parent);
      model.announce('delete', undefined, [parent]);
      model.position = pos;
      return true;
    }
    model.announce('delete', undefined, [atom]);
    model.position = pos;
    return true;
  }

  // In the sup or sub of, e.g. \ln.
  // removing any sub or sup should remove the parent
  if (
    direction === 'backward' &&
    (parent?.command === '\\ln' || parent?.command === '\\log') &&
    atom.parentBranch !== 'body'
  ) {
    const pos = model.offsetOf(parent.leftSibling);
    parent.parent!.removeChild(parent);
    model.announce('delete', undefined, [parent]);
    model.position = pos;
    return true;
  }

  return false;
}

function literalDeletionPlan(model: _Model, direction: 'backward' | 'forward') {
  if (
    model.mathfield.options?.experimentalRowContinuation === false ||
    model.mode !== 'text' ||
    model.mathfield.isSelectionEditable === false ||
    model.selection.ranges.length !== 1
  )
    return undefined;
  if (!model.selectionIsCollapsed) {
    const nodes = model.getAtoms(range(model.selection));
    const scope = nodes.length ? literalRowCommentAtoms(nodes[0]) : undefined;
    if (!scope) return undefined;
    const members = new Set(scope);
    return nodes.every((a) => members.has(a)) ? { nodes, scope } : undefined;
  }
  const cursor = model.at(model.position),
    target = direction === 'backward' ? cursor : cursor.rightSibling;
  const scope = target
    ? literalRowCommentAtoms(target)
    : direction === 'forward'
      ? literalRowCommentAtoms(cursor)
      : undefined;
  return scope ? { nodes: target ? [target] : [], scope } : undefined;
}

/** The command dispatcher must not take its own pre-snapshot for these native
 * literal edits; the same native transaction records the actual committed state.
 */
export function isLiteralCommentDeletion(
  model: _Model,
  direction: 'backward' | 'forward'
): boolean {
  return !!literalDeletionPlan(model, direction);
}

function applyLiteralDeletion(
  model: _Model,
  nodes: readonly Atom[],
  scope: readonly Atom[]
): void {
  const parent = nodes[0].parent!,
    previous = nodes[0].leftSibling,
    selected = new Set(nodes);
  let marker: TextAtom | undefined;
  if (previous.mode !== 'text' || scope.every((a) => selected.has(a))) {
    marker = new TextAtom('', '', { ...nodes[nodes.length - 1].style });
    parent.addChildBefore(marker, nodes[0]);
  }
  for (const atom of nodes) parent.removeChild(atom);
  model.position = model.offsetOf(marker ?? previous);
  model.announce('delete', undefined, [...nodes]);
}

function deleteLiteralComment(
  model: _Model,
  direction: 'backward' | 'forward'
): boolean {
  const plan = literalDeletionPlan(model, direction);
  if (!plan) return false;
  if (
    direction === 'backward' &&
    model.selectionIsCollapsed &&
    canRemoveEmptyRowComment(model)
  )
    return removeEmptyRowComment(model);
  if (
    !plan.nodes.length ||
    (model.selectionIsCollapsed && !plan.nodes[0].value)
  )
    return false;
  return runAlignmentEdit(
    model,
    () => applyLiteralDeletion(model, plan.nodes, plan.scope),
    direction === 'backward' ? 'deleteContentBackward' : 'deleteContentForward'
  );
}

/**
 * Delete the item at the current position
 */
export function deleteBackward(model: _Model): boolean {
  if (!model.mathfield.isSelectionEditable) return false;
  if (isLiteralCommentDeletion(model, 'backward'))
    return deleteLiteralComment(model, 'backward');

  if (!model.contentWillChange({ inputType: 'deleteContentBackward' }))
    return false;

  if (!model.selectionIsCollapsed)
    return deleteRange(model, range(model.selection), 'deleteContentBackward');

  return model.deferNotifications(
    { content: true, selection: true, type: 'deleteContentBackward' },
    () => {
      let target: Atom | null = model.at(model.position);

      if (target && onDelete(model, 'backward', target)) return;

      if (target?.isFirstSibling) {
        if (onDelete(model, 'backward', target.parent!, target.parentBranch))
          return;

        target = null;
      }

      // At the first position: nothing to delete...
      if (!target) {
        model.announce('plonk');
        return;
      }

      const targetParent = target.parent!;
      model.position = model.offsetOf(target.leftSibling);
      targetParent.removeChild(target);
      model.announce('delete', undefined, [target]);

      // If deleting the last LaTeX atom leaves an empty LaTeX group, remove it
      // so the caret is not trapped in command mode.
      if (
        targetParent.type === 'latexgroup' &&
        targetParent.hasEmptyBranch('body')
      ) {
        const pos = model.offsetOf(targetParent.leftSibling);
        targetParent.parent?.removeChild(targetParent);
        model.position = Math.max(0, pos);
      }

      // If the field is now empty, flush the inline shortcut buffer
      // to prevent stale shortcuts from being triggered (issue #2733)
      if (model.root.hasEmptyBranch('body'))
        model.mathfield.flushInlineShortcutBuffer();
    }
  );
}

/**
 * Delete the item forward of the current position, update the position and
 * send notifications
 */
export function deleteForward(model: _Model): boolean {
  if (!model.mathfield.isSelectionEditable) return false;
  if (isLiteralCommentDeletion(model, 'forward'))
    return deleteLiteralComment(model, 'forward');

  if (!model.contentWillChange({ inputType: 'deleteContentForward' }))
    return false;
  if (!model.selectionIsCollapsed)
    return deleteRange(model, range(model.selection), 'deleteContentForward');

  return model.deferNotifications(
    { content: true, selection: true, type: 'deleteContentForward' },
    () => {
      let target: Atom | undefined = model.at(model.position).rightSibling;

      if (target && onDelete(model, 'forward', target)) return;

      if (!target) {
        target = model.at(model.position);
        if (
          target.isLastSibling &&
          onDelete(model, 'forward', target.parent!, target.parentBranch)
        )
          return;

        target = undefined;
      } else if (
        model.at(model.position).isLastSibling &&
        onDelete(model, 'forward', target.parent!, target.parentBranch)
      )
        return;

      if (model.position === model.lastOffset || !target) {
        model.announce('plonk');
        return;
      }

      const targetParent = target.parent!;
      targetParent.removeChild(target);
      let sibling = model.at(model.position)?.rightSibling;
      while (sibling?.type === 'subsup') {
        sibling.parent!.removeChild(sibling);
        sibling = model.at(model.position)?.rightSibling;
      }

      model.announce('delete', undefined, [target]);

      // Same cleanup as backward delete: don't keep an empty LaTeX group.
      if (
        targetParent.type === 'latexgroup' &&
        targetParent.hasEmptyBranch('body')
      ) {
        const pos = model.offsetOf(targetParent.leftSibling);
        targetParent.parent?.removeChild(targetParent);
        model.position = Math.max(0, pos);
      }

      // If the field is now empty, flush the inline shortcut buffer
      // to prevent stale shortcuts from being triggered (issue #2733)
      if (model.root.hasEmptyBranch('body'))
        model.mathfield.flushInlineShortcutBuffer();
    }
  );
}

/**
 * Delete the specified range, as a result of a user action: this will
 * account for special cases such as deleting empty denominator, and will
 * provide appropriate feedback to screen readers.
 *
 * Use model.deleteAtoms() for operations that are not a result of
 * user action.
 */

export function deleteRange(
  model: _Model,
  range: Range,
  type: ContentChangeType
): boolean {
  const result = model.getAtoms(range);
  if (model.mode === 'text' && result.length) {
    const text = literalRowCommentAtoms(result[0]),
      selected = new Set(result);
    if (text?.length === result.length && text.every((a) => selected.has(a))) {
      return model.deferNotifications(
        { content: true, selection: true, type },
        () => applyLiteralDeletion(model, result, text)
      );
    }
  }

  if (result.length > 0 && result[0].parent) {
    //
    //  multiline environment (`\\displaylines`, `multline`, `split`, `gather`, etc...)
    //
    let parent: Atom | undefined = result[0];
    while (parent && !(parent instanceof ArrayAtom)) parent = parent.parent;

    let endArray: Atom | undefined = result[result.length - 1];
    while (endArray && !(endArray instanceof ArrayAtom))
      endArray = endArray.parent;
    if (parent && parent instanceof ArrayAtom) {
      const parentArray = parent;
      if (parentArray && endArray === parentArray && parentArray.isMultiline) {
        // Calculate how many rows the selection spans
        const [startOffset, endOffset] = [
          Math.min(model.position, model.anchor),
          Math.max(model.position, model.anchor),
        ];
        const [startRow, startColumn] = model.at(startOffset).parentBranch! as [
          number,
          number,
        ];
        const [endRow, endColumn] = model.at(endOffset).parentBranch! as [
          number,
          number,
        ];
        const rowSpan = endRow - startRow + 1;

        if (rowSpan >= 2) {
          return model.deferNotifications(
            { content: true, selection: true, type },
            () => {
              // Check if cells exist
              const startCell = parentArray.getCell(startRow, startColumn);
              const endCell = parentArray.getCell(endRow, endColumn);
              if (!startCell || !endCell) return;

              // Delete the atoms in the selection
              model.extractAtoms([startOffset, endOffset]);

              // Get what remains in each cell after extraction
              const remainingStart = parentArray.getCell(startRow, startColumn);
              const remainingEnd = parentArray.getCell(endRow, endColumn);

              // Remove middle rows (if any) - iterate backwards to maintain indices
              for (let i = endRow - 1; i > startRow; i--)
                parentArray.removeRow(i);

              // If start and end were on different rows, merge them
              if (startRow !== endRow) {
                // After removing middle rows, the end row is now at startRow + 1
                const nowRemainingEnd = parentArray.getCell(
                  startRow + 1,
                  startColumn
                );

                if (remainingStart && nowRemainingEnd) {
                  // Merge: content from start row + content from end row
                  const mergedContent = [
                    ...remainingStart.filter((x) => x.type !== 'first'),
                    ...nowRemainingEnd.filter((x) => x.type !== 'first'),
                  ];

                  // Update the start row with merged content
                  parentArray.setCell(startRow, startColumn, mergedContent);

                  // Remove the end row
                  parentArray.removeRow(startRow + 1);
                }
              }

              // Position cursor at the merge point
              const mergedCell = parentArray.getCell(startRow, startColumn);
              if (mergedCell) {
                // Position should be right after what was in the start row originally
                const targetIndex = remainingStart
                  ? remainingStart.filter((x) => x.type !== 'first').length
                  : 0;
                model.position = model.offsetOf(
                  mergedCell[targetIndex] ?? mergedCell[0]
                );
              } else model.position = startOffset;

              parentArray.isDirty = true;
            }
          );
        }
      }
    }
    //
    // Regular case (not multiline)
    //
    let firstChild = result[0].parent!.firstChild;
    if (firstChild.type === 'first') firstChild = firstChild.rightSibling;
    const lastChild = result[result.length - 1].parent!.lastChild;

    let firstSelected = result[0];
    if (firstSelected.type === 'first')
      firstSelected = firstSelected.rightSibling;
    const lastSelected = result[result.length - 1];

    // If we're deleting all the children, also delete the parent
    // (for example for surd/\\sqrt)
    if (firstSelected === firstChild && lastSelected === lastChild) {
      const parent = result[0].parent!;
      if (parent.parent && parent.type !== 'prompt')
        range = [model.offsetOf(parent.leftSibling), model.offsetOf(parent)];
    }

    // If we have a placeholder denominator selected,
    // hoist the denominator
    if (
      result.length === 1 &&
      result[0].type === 'placeholder' &&
      result[0].parent.type === 'genfrac'
    ) {
      const genfrac = result[0].parent!;
      const branch = result[0].parentBranch === 'below' ? 'above' : 'below';
      const pos = model.offsetOf(genfrac.leftSibling);
      return model.deferNotifications(
        { content: true, selection: true, type },
        () => {
          const numer = genfrac.removeBranch(branch);
          if (!(numer.length === 1 && numer[0].type === 'placeholder')) {
            const lastAtom = genfrac.parent!.addChildrenAfter(numer, genfrac);
            genfrac.parent?.removeChild(genfrac);
            model.position = model.offsetOf(lastAtom);
          } else {
            genfrac.parent?.removeChild(genfrac);
            model.position = Math.max(0, pos);
          }
        }
      );
    }
  }
  return model.deferNotifications(
    { content: true, selection: true, type },
    () => {
      // Track special atom parents and their relationship to the selection
      const specialAtomInfo = new Map<
        Atom,
        {
          containsStart: boolean;
          containsEnd: boolean;
        }
      >();

      if (result.length > 0) {
        // Check if the start and end of the selection are in different contexts
        const startAtom = result[0];
        const endAtom = result[result.length - 1];

        // Find all special atom ancestors for both start and end
        const startAncestors = new Set<Atom>();
        let p = startAtom.parent;
        while (p) {
          if (
            (p.type === 'surd' ||
              p.type === 'box' ||
              p.type === 'enclose' ||
              p.type === 'leftright' ||
              p.type === 'genfrac' ||
              p.type === 'overunder') &&
            p.parent
          )
            startAncestors.add(p);

          p = p.parent;
        }

        const endAncestors = new Set<Atom>();
        p = endAtom.parent;
        while (p) {
          if (
            (p.type === 'surd' ||
              p.type === 'box' ||
              p.type === 'enclose' ||
              p.type === 'leftright' ||
              p.type === 'genfrac' ||
              p.type === 'overunder') &&
            p.parent
          )
            endAncestors.add(p);

          p = p.parent;
        }

        // Collect all special atoms that are ancestors of any atom in the selection
        for (const atom of result) {
          p = atom.parent;
          while (p) {
            if (
              (p.type === 'surd' ||
                p.type === 'box' ||
                p.type === 'enclose' ||
                p.type === 'leftright' ||
                p.type === 'genfrac' ||
                p.type === 'overunder') &&
              p.parent
            ) {
              if (!specialAtomInfo.has(p)) {
                specialAtomInfo.set(p, {
                  containsStart: startAncestors.has(p),
                  containsEnd: endAncestors.has(p),
                });
              }
              break; // Only track the innermost special atom
            }
            p = p.parent;
          }
        }
      }

      // Delete the atoms
      const startPos = Math.min(...range);
      model.deleteAtoms(range);

      // After deletion, check if any special atoms should be removed or hoisted
      for (const [specialAtom, info] of specialAtomInfo) {
        // Check if the atom still exists (it might have been deleted)
        if (!specialAtom.parent) continue;

        // Check if this was a boundary-crossing deletion
        // (selection started outside and ended inside, or vice versa)
        const isBoundaryCrossing = info.containsStart !== info.containsEnd;

        // For surd/box/enclose/leftright: handle both empty and boundary-crossing cases
        if (
          specialAtom.type === 'surd' ||
          specialAtom.type === 'box' ||
          specialAtom.type === 'enclose' ||
          specialAtom.type === 'leftright'
        ) {
          const body = specialAtom.branch('body');
          const bodyEmpty =
            !body ||
            body.length === 0 ||
            (body.length === 1 && body[0].type === 'placeholder');

          if (bodyEmpty) {
            // Body is empty, remove the special atom
            const pos = model.offsetOf(specialAtom.leftSibling);
            specialAtom.parent.removeChild(specialAtom);
            model.position = Math.max(0, pos);
          } else if (
            isBoundaryCrossing &&
            !info.containsStart &&
            info.containsEnd
          ) {
            // Selection started outside and ended inside - hoist remaining content
            const pos = model.offsetOf(specialAtom.leftSibling);
            const content = specialAtom.removeBranch('body');
            if (content && content.length > 0)
              specialAtom.parent.addChildrenAfter(content, specialAtom);

            specialAtom.parent.removeChild(specialAtom);
            model.position = Math.max(0, pos);
          }
        }

        // For genfrac: if both branches are empty/placeholder, remove it
        // If one branch is empty, hoist the other
        // Also handle boundary-crossing deletions
        if (specialAtom.type === 'genfrac') {
          const above = specialAtom.branch('above');
          const below = specialAtom.branch('below');

          const aboveEmpty =
            !above ||
            above.length === 0 ||
            (above.length === 1 && above[0].type === 'placeholder');
          const belowEmpty =
            !below ||
            below.length === 0 ||
            (below.length === 1 && below[0].type === 'placeholder');

          if (aboveEmpty && belowEmpty) {
            // Both empty, remove the fraction
            const pos = model.offsetOf(specialAtom.leftSibling);
            specialAtom.parent.removeChild(specialAtom);
            model.position = Math.max(0, pos);
          } else if (aboveEmpty && !belowEmpty) {
            // Hoist the denominator
            const pos = model.offsetOf(specialAtom.leftSibling);
            const content = specialAtom.removeBranch('below');
            if (content && content.length > 0)
              specialAtom.parent.addChildrenAfter(content, specialAtom);

            specialAtom.parent.removeChild(specialAtom);
            model.position = Math.max(0, pos);
          } else if (!aboveEmpty && belowEmpty) {
            // Hoist the numerator
            const pos = model.offsetOf(specialAtom.leftSibling);
            const content = specialAtom.removeBranch('above');
            if (content && content.length > 0)
              specialAtom.parent.addChildrenAfter(content, specialAtom);

            specialAtom.parent.removeChild(specialAtom);
            model.position = Math.max(0, pos);
          } else if (
            isBoundaryCrossing &&
            !info.containsStart &&
            info.containsEnd
          ) {
            // Selection started outside and ended inside - hoist whatever remains
            // For fractions, we need to check which branch has content and hoist it
            if (!aboveEmpty && !belowEmpty) {
              // Both have content - this is a more complex case
              // For now, just hoist the numerator
              const pos = model.offsetOf(specialAtom.leftSibling);
              const content = specialAtom.removeBranch('above');
              if (content && content.length > 0)
                specialAtom.parent.addChildrenAfter(content, specialAtom);

              specialAtom.parent.removeChild(specialAtom);
              model.position = Math.max(0, pos);
            }
          }
        }
      }

      // Set position to where deletion started if not already set
      if (specialAtomInfo.size === 0) model.position = startPos;

      // If the field is now empty, flush the inline shortcut buffer
      // to prevent stale shortcuts from being triggered (issue #2733)
      if (model.root.hasEmptyBranch('body'))
        model.mathfield.flushInlineShortcutBuffer();
    }
  );
}

function deleteRow(
  model: _Model,
  atom: Atom,
  row: number,
  direction: 'forward' | 'backward'
): boolean {
  if (!(atom instanceof ArrayAtom)) return false;
  if (!atom.isMultiline) return false;
  if (atom.rows.length === 1) return false;

  // @fixme: we currently only handle the case where there is only one column
  // but in some cases (e.g. `align`) there could be more than one column
  if (atom.rows[row].length > 1) return false;

  // A row join requires a destination. Consume the key at either outer
  // boundary before removing the source row.
  if (direction === 'forward' ? row === atom.rowCount - 1 : row === 0)
    return true;

  // Capture the content of the current cell
  const content = atom.getCell(row, 0);
  if (!content) return false;

  atom.removeRow(row);

  // If going backward, move to the end of the previous line
  if (direction === 'backward') {
    const prevLine = atom.getCell(row - 1, 0);
    if (!prevLine) {
      // If we can't get the previous line, just position at the array
      model.position = model.offsetOf(atom);
      return true;
    }

    // Handle empty prevLine - position at the array itself instead of trying to access prevLine[length-1]
    if (prevLine.length > 0)
      model.position = model.offsetOf(prevLine[prevLine.length - 1]);
    else {
      // prevLine is empty - position at the array atom itself
      model.position = model.offsetOf(atom);
    }
    // Add content from the deleted cell to the end of the previous line
    atom.setCell(row - 1, 0, [...prevLine, ...content]);
  } else {
    // If going forward, move to the beginning of the next line
    const nextLine = atom.getCell(row, 0);
    if (!nextLine) {
      // If we can't get the next line, just position at the array
      model.position = model.offsetOf(atom);
      return true;
    }

    // Handle empty nextLine - position at the array itself instead of trying to access nextLine[0]
    if (nextLine.length > 0) model.position = model.offsetOf(nextLine[0]);
    else {
      // nextLine is empty - position at the array atom itself
      model.position = model.offsetOf(atom);
    }
    // Add content from the deleted cell to the beginning of the next line
    atom.setCell(row, 0, [...content, ...nextLine]);
  }

  return true;
}

// function isCellEmpty(cell: [number, number]): boolean {}

// function atCellEdge(
//   cell: [number, number],
//   direction: 'forward' | 'backward'
// ): boolean {}

// function isRowEmpty(row: number): boolean {}

// /** Return position of cell edge */
// function cellEdge(
//   cell: [number, number],
//   direction: 'forward' | 'backward'
// ): number {}
