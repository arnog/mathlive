import type { Expression } from '../public/core-types';

import type { InsertOptions, Offset, OutputFormat } from '../public/core-types';

import { requestUpdate } from './render';

import { LEFT_DELIM } from '../core/delimiters';
import { parseLatex } from '../core/parser';
import { fromJson } from '../core/atom';
import { Atom } from '../core/atom-class';
import {
  isAutomaticRowComment,
  preserveEmptyRootCommentContinuation,
} from '../editor-model/array';
import { completeRelation } from '../editor-model/continuation-grammar';
import { makeEnvironment } from '../latex-commands/environments';
import { MAX_LATEX_INPUT_LENGTH } from '../core/latex-limits';
import { selectedRows } from '../editor-model/row-navigation';
import { ArrayAtom } from '../atoms/array';
import { LeftRightAtom } from '../atoms/leftright';

import { range } from '../editor-model/selection-utils';
import { _Model } from '../editor-model/model-private';
import { applyStyleToUnstyledAtoms } from '../editor-model/styling';
import {
  parseMathString,
  trimModeShiftCommand,
} from '../formats/parse-math-string';

import { _Mathfield } from './mathfield-private';
import { ModeEditor } from './mode-editor';

// Invert rowSlice for a matching whole-row selection. Keep the outer
// boundaries of the selection and copy only internal row separators.
function pasteRows(model: _Model, source: ArrayAtom): boolean {
  const target = selectedRows(model);
  if (!target) return false;
  const { array, first, last } = target;
  if (
    source.environmentName !== array.environmentName ||
    source.rowCount !== last - first + 1 ||
    source.colCount !== array.colCount ||
    JSON.stringify(source.colFormat) !== JSON.stringify(array.colFormat)
  )
    return false;

  const gaps = [...array.rowGaps];
  for (let r = first; r <= last; r++) {
    for (let c = 0; c < array.colCount; c++)
      array.setCell(r, c, source.getCell(r - first, c)!);
    if (r < last) gaps[r] = source.rowGaps[r - first];
  }
  array.rowGaps = gaps;
  array.rowLines = [
    ...array.rowLines.filter((line) => line <= first),
    ...source.rowLines
      .filter((line) => line > 0 && line < source.rowCount)
      .map((line) => first + line),
    ...array.rowLines.filter((line) => line > last),
  ];
  const end = array.getCell(last, array.colCount - 1)!;
  model.position = model.offsetOf(end[end.length - 1]);
  return true;
}

// Reuse native parsing and the continuation grammar for complete lines.
// Leave explicit LaTeX, nested destinations and ambiguous input to normal paste.
function pastedEquations(model: _Model, text: string): ArrayAtom | undefined {
  if (
    !model.mathfield.options?.experimentalRowContinuation ||
    model.mode !== 'math' ||
    model.lastOffset !== 0 ||
    text.length > MAX_LATEX_INPUT_LENGTH ||
    !text.includes('\n') ||
    /[\\$&%#{}]/u.test(text)
  )
    return undefined;
  const lines = text.trim().split(/\r?\n/u);
  if (lines.length < 2) return undefined;
  const cells: Atom[][][] = [];
  for (const line of lines) {
    if (!line.trim()) return undefined;
    const [, atoms] = convertStringToAtoms(model, line, () => '', {
      format: 'auto',
    });
    const parts = completeRelation(atoms);
    if (!parts) return undefined;
    cells.push([parts.left, [parts.relation, ...parts.right]]);
  }
  return makeEnvironment('alignedat', cells, [], [null, '1']);
}

export class MathModeEditor extends ModeEditor {
  constructor() {
    super('math');
  }

  onPaste(mathfield: _Mathfield, data: DataTransfer | string | null): boolean {
    if (!data) return false;
    const model = mathfield.model;
    const root = model.root;
    if (
      !model.canApplyEdit({
        data: typeof data === 'string' ? data : null,
        dataTransfer: typeof data === 'string' ? null : data,
        inputType: 'insertFromPaste',
      })
    )
      return false;

    // Resolve the caret mode before the transaction snapshots the paste.
    function updatePasteMode(): void {
      if (!model.selectionIsCollapsed || model.mode === 'text') return;
      const cursor = model.at(model.position);
      if (cursor.mode !== 'text' || !model.canChangeMode('text')) return;
      // The host can move the selection or replace the field during the event.
      if (
        model.mathfield === mathfield &&
        mathfield.model === model &&
        model.root === root &&
        model.selectionIsCollapsed &&
        model.at(model.position) === cursor
      )
        model.mode = 'text';
    }

    let text = '';
    let format: 'auto' | OutputFormat = 'auto';

    //
    // 1/ Try to get serialized atoms
    //
    let json =
      typeof data !== 'string' ? data.getData('application/json+mathlive') : '';
    let atoms: Atom[] | undefined;
    if (json) {
      try {
        const atomJson: unknown = JSON.parse(json);
        if (Array.isArray(atomJson) && atomJson.length > 0)
          atoms = fromJson(atomJson) as unknown as Atom[];
      } catch {
        // Invalid rich data may still have usable LaTeX/plain-text flavors.
      }
    }
    if (atoms?.some((a) => a.type !== 'first')) {
      // Rich clipboard data imports authored content. Undo JSON may restore a
      // transient continuation, but paste must not make an imported row cancellable.
      for (const atom of atoms.flatMap((a) => [a, ...a.children]))
        if (atom instanceof ArrayAtom) atom.generatedContinuation = undefined;
      const pasted = atoms;
      mathfield.runStructuralTransaction(() => {
        if (
          pasted.length === 1 &&
          pasted[0] instanceof ArrayAtom &&
          pasteRows(model, pasted[0])
        ) {
          updatePasteMode();
          return;
        }
        if (!model.selectionIsCollapsed)
          model.deleteAtoms(range(model.selection));
        const cursor = model.at(model.position);

        if (cursor.parent instanceof ArrayAtom) {
          console.assert(cursor.parentBranch !== undefined);
          // Use 'first' atoms as environment column delimiters.
          const columns: Atom[][] = [];
          let buffer: Atom[] = [];
          // Trim boundary sentinels from the imported atom list.
          if (pasted[0].type === 'first') pasted.shift();
          if (pasted[pasted.length - 1].type === 'first') pasted.pop();
          for (const atom of pasted) {
            if (atom.type === 'first' && buffer.length > 0) {
              columns.push(buffer);
              buffer = [atom];
            } else buffer.push(atom);
          }
          if (buffer.length > 0) columns.push(buffer);

          // expand environment columns to paste size
          let currentRow = Number(cursor.parentBranch![0]);
          let currentColumn = Number(cursor.parentBranch![1]);
          const maxColumns = cursor.parent.maxColumns;
          const originalColumns = cursor.parent.colCount;
          const originalRow = currentRow;
          while (
            cursor.parent.colCount - currentColumn < columns.length &&
            cursor.parent.colCount < maxColumns
          )
            cursor.parent.addColumn();

          // add content to the first cell
          cursor.parent.addChildrenAfter(columns[0], cursor);
          // Insert before unselected content in neighbouring cells.
          for (let i = 1; i < columns.length; i++) {
            currentColumn++;
            if (currentColumn >= maxColumns) {
              currentColumn = 0;
              cursor.parent.addRowAfter(currentRow);
              currentRow++;
            }
            const tail =
              currentRow === originalRow && currentColumn < originalColumns
                ? cursor.parent.getCell(currentRow, currentColumn)!.slice(1)
                : [];
            cursor.parent.setCell(currentRow, currentColumn, [
              ...columns[i],
              ...tail,
            ]);
          }
        } else {
          cursor.parent!.addChildrenAfter(
            pasted.filter((a) => a.type !== 'first'),
            cursor
          );
        }

        model.position = model.offsetOf(pasted[pasted.length - 1]);
        updatePasteMode();
      });
      model.contentDidChange({ inputType: 'insertFromPaste' });
      requestUpdate(mathfield);
      return true;
    }

    //
    // 2/ Try to get a MathJSON data type
    //
    json = typeof data !== 'string' ? data.getData('application/json') : '';
    if (json && globalThis.MathfieldElement.computeEngine) {
      try {
        const expr = JSON.parse(json);
        if (typeof expr === 'object' && 'latex' in expr && expr.latex)
          text = expr.latex;
        if (!text) {
          const box = globalThis.MathfieldElement.computeEngine.box(expr);
          if (box && !box.has('Error')) text = box.latex;
        }
        if (!text) format = 'latex';
      } catch {}
    }

    //
    // 3/ Try to get raw LaTeX
    //

    if (!text && typeof data !== 'string') {
      text = data.getData('application/x-latex');
      if (text) format = 'latex';
    }

    //
    // 4/ If that didn't work, try some plain text
    // (could be LaTeX, could be ASCIIMath)
    //
    if (!text)
      text = typeof data === 'string' ? data : data.getData('text/plain');

    if (text) {
      let wasLatex: boolean;
      [wasLatex, text] = trimModeShiftCommand(text);
      if (format === 'auto' && wasLatex) format = 'latex';
      const rows = format === 'auto' && pastedEquations(model, text);
      if (rows) {
        mathfield.runStructuralTransaction(() => {
          root.body = [rows];
          const end = rows.getCell(rows.rowCount - 1, 1)!;
          model.position = model.offsetOf(end[end.length - 1]);
        });
        model.contentDidChange({ inputType: 'insertFromPaste' });
        requestUpdate(mathfield);
        return true;
      }
      mathfield.runStructuralTransaction(() => {
        this.insert(model, text, { format, silenceNotifications: true });
        updatePasteMode();
      });
      model.contentDidChange({ inputType: 'insertFromPaste', data: text });
      requestUpdate(mathfield);
      return true;
    }

    return false;
  }

  insert(model: _Model, input: string, options: InsertOptions): boolean {
    const data =
      typeof input === 'string'
        ? input
        : (globalThis.MathfieldElement.computeEngine?.box(input).latex ?? '');

    if (
      !options.silenceNotifications &&
      !model.contentWillChange({ data, inputType: 'insertText' })
    )
      return false;

    if (!options.insertionMode) options.insertionMode = 'replaceSelection';
    if (!options.selectionMode) options.selectionMode = 'placeholder';
    if (!options.format) options.format = 'auto';

    const restoreComment =
      options.insertionMode !== 'replaceAll' && isAutomaticRowComment(model)
        ? preserveEmptyRootCommentContinuation(model)
        : undefined;
    const { silenceNotifications } = model;
    if (options.silenceNotifications) model.silenceNotifications = true;

    const contentWasChanging = model.silenceNotifications;
    model.silenceNotifications = true;

    //
    // 1/ Calculate the arguments (#0, #@, #?)
    //

    const args: Record<string, string> = {
      '?': '\\placeholder{}',
      '@': '\\placeholder{}',
    };

    // 1.1/ Save the content of the selection, if any
    args[0] =
      options.insertionMode === 'replaceAll'
        ? ''
        : model.getValue(model.selection, 'latex-unstyled');

    //
    // Delete any selected items
    //
    if (options.insertionMode === 'replaceSelection')
      model.deleteAtoms(range(model.selection));
    else if (options.insertionMode === 'replaceAll') model.deleteAtoms();
    else if (options.insertionMode === 'insertBefore')
      model.collapseSelection('backward');
    else if (options.insertionMode === 'insertAfter')
      model.collapseSelection('forward');

    //
    // Delete any placeholders before or after the insertion point
    //
    const currentAtom = model.at(model.position);
    if (
      currentAtom &&
      !currentAtom.isLastSibling &&
      model.at(model.position + 1)?.type === 'placeholder'
    ) {
      // Before a `placeholder`
      model.deleteAtoms([model.position, model.position + 1]);
    } else if (currentAtom?.type === 'placeholder') {
      // After a `placeholder`
      model.deleteAtoms([model.position - 1, model.position]);
    }

    //
    // Calculate the implicit argument (#@)
    //
    let implicitArgumentOffset = -1;
    if (args[0]) {
      // There was a selection, we'll use it for #@
      args['@'] = args[0];
    } else if (typeof input === 'string' && /(^|[^\\])#@/.test(input)) {
      // We'll use the preceding `mord`s for it (implicit argument)
      implicitArgumentOffset = getImplicitArgOffset(model);
      if (implicitArgumentOffset >= 0) {
        args['@'] = model.getValue(
          implicitArgumentOffset,
          model.position,
          'latex'
        );
      }
    }

    if (!args[0]) args[0] = args['?'];

    //
    // 2/ Make atoms for the input
    //

    let usedArg = false;
    const argFunction = (arg: string): string => {
      usedArg = true;
      return args[arg];
    };

    let [format, newAtoms] = convertStringToAtoms(
      model,
      input,
      argFunction,
      options
    );
    if (!newAtoms) return false;

    const insertingFraction =
      newAtoms.length === 1 && newAtoms[0].type === 'genfrac';

    const atomAtPos = model.at(model.position);
    if (
      insertingFraction &&
      implicitArgumentOffset >= 0 &&
      typeof model.mathfield.options.isImplicitFunction === 'function' &&
      atomAtPos &&
      model.mathfield.options.isImplicitFunction(atomAtPos.command)
    ) {
      // If this is a fraction, and the implicit argument is a function,
      // try again, but without the implicit argument
      // If `\sin` and a fraction is inserted, we want `\sin \frac{}{}`,
      // not `\frac{\sin{}}{}`
      args['@'] = args['?'];
      usedArg = false;
      [format, newAtoms] = convertStringToAtoms(
        model,
        input,
        argFunction,
        options
      );
    } // Implicit argument deletion is deferred until after insertion:
    // deleting before insertion empties the field and breaks cursor positioning (#2974)

    //
    // 3/ Insert the new atoms
    //

    // Save the implicit argument range before insertion (in case model.position changes)
    const implicitArgEndOffset = model.position;

    if (newAtoms.length === 1 && newAtoms[0].isRoot) model.root = newAtoms[0];
    else {
      const atom = model.at(model.position);
      const parent = atom?.parent ?? model.root;
      const hadEmptyBody = parent.hasEmptyBranch('body');

      // Are we inserting a fraction inside a leftright?
      if (
        insertingFraction &&
        format !== 'latex' &&
        model.mathfield.options.removeExtraneousParentheses &&
        parent instanceof LeftRightAtom &&
        parent.leftDelim === '(' &&
        hadEmptyBody
      ) {
        // Remove the leftright
        // i.e. `\left(\frac{}{}\right))` -> `\frac{}{}`
        const newParent = parent.parent!;
        const branch = parent.parentBranch!;
        newParent.removeChild(parent);
        newParent.setChildren(newAtoms, branch);
      }

      const cursor = model.at(model.position);
      if (cursor) {
        const anchor = model.mathfield.options.experimentalRowContinuation
          ? rowInsertionAnchor(cursor)
          : cursor;
        anchor.parent!.addChildrenAfter(newAtoms, anchor);
      } else {
        // cursor can be null when deferred implicit arg deletion
        // leaves model.position pointing past the last atom
        const body = parent.branch('body');
        const firstAtom = body?.[0];
        if (firstAtom) {
          parent.addChildrenAfter(newAtoms, firstAtom);
        } else {
          parent.setChildren(newAtoms, 'body');
        }
      }

      if (implicitArgumentOffset >= 0) {
        model.deleteAtoms([implicitArgumentOffset, implicitArgEndOffset]);

        // deleteAtoms can leave "first" atoms pointing to removed parents
        const rootBody = model.root.branch('body');
        if (rootBody) {
          for (const child of rootBody) {
            if (child.parent !== model.root) {
              child.parent = model.root;
              child.parentBranch = 'body';
            }
          }
        }
      }

      if (format === 'latex' && typeof input === 'string') {
        // If we are given a latex string with no arguments, store it as
        // "verbatim latex".
        // Caution: we can only do this if the `serialize()` for this parent
        // would return an empty string. If the latex is generated using other
        // properties than parent.body, for example by adding '\left.' and
        // '\right.' with a 'leftright' type, we can't use this shortcut.
        if (parent?.type === 'root' && hadEmptyBody && !usedArg)
          parent!.verbatimLatex = input;
      }
    }

    //
    // 4/ Prepare to dispatch notifications
    // (for selection changes, then content change)
    //
    restoreComment?.();
    model.silenceNotifications = contentWasChanging;

    const lastNewAtom = newAtoms[newAtoms.length - 1];

    //
    // Update the anchor's location
    //
    if (options.selectionMode === 'placeholder') {
      // Move to the next placeholder
      let placeholder: Atom | undefined;
      if (newAtoms.length === 1 && newAtoms[0].type === 'genfrac') {
        const numerator = newAtoms[0].branch('above');
        placeholder = numerator?.find((x) => x.type === 'placeholder');
        if (!placeholder) {
          const denominator = newAtoms[0].branch('below');
          placeholder = denominator?.find((x) => x.type === 'placeholder');
        }
      }

      if (!placeholder) {
        placeholder = newAtoms
          .flatMap((x) => [x, ...x.children])
          .find((x) => x.type === 'placeholder');
      }

      if (placeholder) {
        const placeholderOffset = model.offsetOf(placeholder);
        model.setSelection(placeholderOffset - 1, placeholderOffset);
        model.announce('move'); // Should have placeholder selected
      } else if (lastNewAtom) {
        const body = lastNewAtom.body;
        const hadEmptyBody = lastNewAtom.hasEmptyBranch('body');
        if (body && hadEmptyBody) {
          // Some commands have a body which behaves like a placeholder (such as square root)
          model.setSelection(
            model.offsetOf(body[0]),
            model.offsetOf(body[body.length - 1]) + 1
          );
        } else {
          // No placeholder found, move to right after what we just inserted
          model.position = model.offsetOf(lastNewAtom);
        }
      }
    } else if (options.selectionMode === 'before') {
      // Do nothing: don't change the position.
    } else if (options.selectionMode === 'after') {
      if (lastNewAtom) model.position = model.offsetOf(lastNewAtom);
    } else if (options.selectionMode === 'item')
      model.setSelection(model.anchor, model.offsetOf(lastNewAtom));

    model.contentDidChange({ data, inputType: 'insertText' });

    model.silenceNotifications = silenceNotifications;

    return true;
  }
}

// Two visible caret boundaries span multiple native atoms or cells.
function rowInsertionAnchor(cursor: Atom): Atom {
  const parent = cursor.parent;
  const branch = cursor.parentBranch;
  if (
    cursor.type === 'first' &&
    parent instanceof ArrayAtom &&
    Array.isArray(branch) &&
    branch[0] === 0 &&
    branch[1] === 1
  ) {
    // Home can land in the sign cell instead of the empty operand.
    return parent.missingFirstOperand ?? cursor;
  }
  // Following mathematics belongs after the entire annotated operand.
  if (!(
    cursor instanceof ArrayAtom ||
    cursor instanceof LeftRightAtom ||
    cursor.command === '\\qquad'
  ))
    return cursor;
  const next = cursor.rightSibling;
  const operations =
    next?.command === '\\qquad'
      ? next.rightSibling
      : cursor.command === '\\qquad'
        ? next
        : undefined;
  return operations instanceof ArrayAtom && operations.operationTarget
    ? operations
    : cursor;
}

function convertStringToAtoms(
  model: _Model,
  s: string | Expression,
  args: (arg: string) => string,
  options: InsertOptions
): [OutputFormat, readonly Atom[]] {
  let format: OutputFormat | undefined = undefined;
  let result: readonly Atom[] = [];

  if (typeof s !== 'string') {
    const ce = globalThis.MathfieldElement.computeEngine;
    if (!ce) return ['latex', []];

    [format, s] = ['latex', ce.box(s as Expression).latex as string];
    result = parseLatex(s, { context: model.mathfield.context });
  } else if (typeof s === 'string' && options.format === 'ascii-math') {
    [format, s] = parseMathString(s, {
      format: 'ascii-math',
      inlineShortcuts: model.mathfield.options.inlineShortcuts,
    });
    result = parseLatex(s, { context: model.mathfield.context });

    // Simplify result.
    if (
      format !== 'latex' &&
      model.mathfield.options.removeExtraneousParentheses
    )
      result = result.map((x) => removeExtraneousParenthesis(x));
  } else if (options.format === 'auto' || options.format?.startsWith('latex')) {
    if (options.format === 'auto') {
      [format, s] = parseMathString(s, {
        format: 'auto',
        inlineShortcuts: model.mathfield.options.inlineShortcuts,
      });
    }

    // If the whole string is bracketed by a mode shift command, remove it
    if (options.format === 'latex') [, s] = trimModeShiftCommand(s);

    result = parseLatex(s, {
      context: model.mathfield.context,
      args: args,
    });

    // Simplify result.
    if (
      options.format !== 'latex' &&
      model.mathfield.options.removeExtraneousParentheses
    )
      result = result.map((x) => removeExtraneousParenthesis(x));
  }

  //
  // Some atoms may already have a style (for example if there was an
  // argument, i.e. the selection, that this was applied to).
  // So, don't apply style to atoms that are already styled, but *do*
  // apply it to newly created atoms that have no style yet.
  //
  applyStyleToUnstyledAtoms(result, options.style);

  return [format ?? 'latex', result];
}

function removeExtraneousParenthesis(atom: Atom): Atom {
  if (
    atom instanceof LeftRightAtom &&
    atom.leftDelim !== '(' &&
    atom.rightDelim === ')'
  ) {
    const children = atom.body?.filter((x) => x.type !== 'first');
    // If this is a single frac inside a leftright: remove the leftright
    if (children?.length === 1 && children[0].type === 'genfrac')
      return children[0];
  }

  for (const branch of atom.branches) {
    if (!atom.hasEmptyBranch(branch)) {
      atom.setChildren(
        atom.branch(branch)!.map((x) => removeExtraneousParenthesis(x)),
        branch
      );
    }
  }

  if (atom instanceof ArrayAtom) {
    atom.forEachCell((cell, row, column) => {
      atom.setCell(
        row,
        column,
        cell.map((x) => removeExtraneousParenthesis(x))
      );
    });
  }

  return atom;
}

/**
 * Locate the offset before the insertion point that would indicate
 * a good place to select as an implicit argument.
 *
 * For example with '1+\sin(x)', if the insertion point is at the
 * end, the implicit arg offset would be after the plus. As a result,
 * inserting a fraction after the sin would yield: '1+\frac{\sin(x)}{\placeholder{}}'
 */
function getImplicitArgOffset(model: _Model): Offset {
  let atom = model.at(model.position);
  if (!atom) return -1;

  if (atom.mode === 'text') {
    while (!atom.isFirstSibling && atom.mode === 'text')
      atom = atom.leftSibling;

    return model.offsetOf(atom);
  }

  // Find the first 'mrel', 'mbin', etc... to the left of the insertion point
  // until the first sibling.
  // Terms inside of delimiters (parens, brackets, etc) are grouped and kept together.
  const atomAtCursor = atom;
  let afterDelim = false;

  if (atom.type === 'mclose') {
    const delim = LEFT_DELIM[atom.value];
    while (
      !atom.isFirstSibling &&
      !(atom.type === 'mopen' && atom.value === delim)
    ) {
      const left = atom.leftSibling;
      if (!left) break;
      atom = left;
    }
    if (!atom.isFirstSibling) {
      const left = atom.leftSibling;
      if (left) atom = left;
    }
    afterDelim = true;
  } else if (atom.type === 'leftright') {
    const left = atom.leftSibling;
    if (left) atom = left;
    afterDelim = true;
  }

  if (afterDelim) {
    while (!atom.isFirstSibling && (atom.isFunction || isImplicitArg(atom))) {
      const left = atom.leftSibling;
      if (!left) break;
      atom = left;
    }
  } else {
    const delimiterStack: string[] = [];

    while (
      !atom.isFirstSibling &&
      (isImplicitArg(atom) || delimiterStack.length > 0)
    ) {
      if (atom.type === 'mclose') delimiterStack.unshift(atom.value);

      if (
        atom.type === 'mopen' &&
        delimiterStack.length > 0 &&
        atom.value === LEFT_DELIM[delimiterStack[0]]
      )
        delimiterStack.shift();

      const left = atom.leftSibling;
      if (!left) break;
      atom = left;
    }
  }

  if (atomAtCursor === atom) return -1;

  return model.offsetOf(atom);
}

/**
 * Check if the atom is part of a scientific notation pattern
 * Handles both: 5e-2 and 3.14×10^-2 formats
 */
function isPartOfScientificNotation(atom: Atom): boolean {
  // Pattern 1: 'e' notation (e.g., 5e-2, 3.14e+10)
  // Check if this is 'e' preceded by a digit
  if (atom.type === 'mord' && atom.value === 'e') {
    const left = atom.leftSibling;
    if (left && left.isDigit()) return true;
  }

  // Check if this is '+' or '-' preceded by 'e' and that 'e' is preceded by a digit
  // Note: minus might be '-' (hyphen-minus) or '−' (minus sign U+2212)
  if (
    atom.type === 'mbin' &&
    (atom.value === '+' || atom.value === '-' || atom.value === '−')
  ) {
    const left = atom.leftSibling;
    const right = atom.rightSibling;
    if (
      left?.type === 'mord' &&
      left.value === 'e' &&
      right &&
      right.isDigit()
    ) {
      const leftLeft = left.leftSibling;
      if (leftLeft && leftLeft.isDigit()) return true;
    }
  }

  // Pattern 2: ×10^ notation (e.g., 3.14×10^-2, 5×10^3)
  // The structure is: digit(s) × 1 0 subsup
  // where the subsup has the exponent in its superscript branch

  // Check if this is a subsup atom (the ^ part after 10)
  if (atom.type === 'subsup') {
    // Check if left siblings are "0" and "1"
    const left1 = atom.leftSibling; // should be "0"
    if (left1 && left1.isDigit() && left1.value === '0') {
      const left2 = left1.leftSibling; // should be "1"
      if (left2 && left2.isDigit() && left2.value === '1') {
        // Check if preceded by × (times)
        const left3 = left2.leftSibling;
        if (
          left3?.type === 'mbin' &&
          (left3.value === '×' || left3.value === '\\times')
        ) {
          // Check if the times is preceded by a digit
          const left4 = left3.leftSibling;
          if (left4 && left4.isDigit()) return true;
        }
      }
    }
  }

  // Check if this is "0" that's part of "10^"
  if (atom.isDigit() && atom.value === '0') {
    const left = atom.leftSibling; // should be "1"
    const right = atom.rightSibling; // should be subsup
    if (
      left &&
      left.isDigit() &&
      left.value === '1' &&
      right?.type === 'subsup'
    ) {
      // Check if "1" is preceded by ×
      const left2 = left.leftSibling;
      if (
        left2?.type === 'mbin' &&
        (left2.value === '×' || left2.value === '\\times')
      ) {
        // Check if × is preceded by a digit
        const left3 = left2.leftSibling;
        if (left3 && left3.isDigit()) return true;
      }
    }
  }

  // Check if this is "1" that's part of "10^"
  if (atom.isDigit() && atom.value === '1') {
    const right1 = atom.rightSibling; // should be "0"
    if (right1 && right1.isDigit() && right1.value === '0') {
      const right2 = right1.rightSibling; // should be subsup
      if (right2?.type === 'subsup') {
        // Check if preceded by ×
        const left = atom.leftSibling;
        if (
          left?.type === 'mbin' &&
          (left.value === '×' || left.value === '\\times')
        ) {
          // Check if × is preceded by a digit
          const left2 = left.leftSibling;
          if (left2 && left2.isDigit()) return true;
        }
      }
    }
  }

  // Check if this is × (times) in the pattern digit × 10^exponent
  if (
    atom.type === 'mbin' &&
    (atom.value === '×' || atom.value === '\\times')
  ) {
    const left = atom.leftSibling;
    const right1 = atom.rightSibling; // should be "1"
    if (
      left &&
      left.isDigit() &&
      right1 &&
      right1.isDigit() &&
      right1.value === '1'
    ) {
      const right2 = right1.rightSibling; // should be "0"
      if (right2 && right2.isDigit() && right2.value === '0') {
        const right3 = right2.rightSibling; // should be subsup
        if (right3?.type === 'subsup') return true;
      }
    }
  }

  return false;
}

/**
 *
 * Predicate returns true if the atom should be considered an implicit argument.
 *
 * Used for example when typing "/" to insert a fraction: all the atoms to
 * the left of insertion point that return true for `isImplicitArg()` will
 * be included as the numerator
 */
function isImplicitArg(atom: Atom): boolean {
  // A digit, or a decimal point
  if (atom.isDigit()) return true;

  // Check for scientific notation patterns
  if (isPartOfScientificNotation(atom)) return true;

  if (
    atom.type &&
    /^(mord|surd|subsup|leftright|mop|mclose)$/.test(atom.type)
  ) {
    // Exclude `\int`, \`sum`, etc...
    if (atom.type === 'extensible-symbol') return false;

    return true;
  }

  return false;
}

new MathModeEditor();
