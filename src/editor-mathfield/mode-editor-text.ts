import type { InsertOptions } from '../public/core-types';

import { parseLatex } from '../core/core';
import type { ContextInterface } from '../core/types';
import { Atom } from '../core/atom-class';
import { TextAtom } from '../atoms/text';
import {
  isAutomaticRowComment,
  canInsertRowCommentText,
  preserveEmptyRootCommentContinuation,
} from '../editor-model/array';
import { _Model } from '../editor-model/model-private';
import { range } from '../editor-model/selection-utils';
import { applyStyleToUnstyledAtoms } from '../editor-model/styling';

import { _Mathfield } from './mathfield-private';
import { ModeEditor } from './mode-editor';
import { requestUpdate } from './render';

export class TextModeEditor extends ModeEditor {
  constructor() {
    super('text');
  }

  onPaste(mathfield: _Mathfield, data: DataTransfer | string | null): boolean {
    if (!data) return false;

    const text = typeof data === 'string' ? data : data.getData('text/plain');
    if (isAutomaticRowComment(mathfield.model)) {
      const model = mathfield.model;
      if (
        !text ||
        !canInsertRowCommentText(model, text) ||
        !model.canApplyEdit({ inputType: 'insertFromPaste', data: text })
      )
        return false;
      mathfield.runStructuralTransaction(() => {
        if (!this.insert(model, text, { silenceNotifications: true }))
          throw Error('COMMENT_PASTE_STATE_CHANGED');
      });
      model.contentDidChange({ inputType: 'insertFromPaste' });
      requestUpdate(mathfield);
      return true;
    }

    if (
      text &&
      mathfield.model.contentWillChange({
        inputType: 'insertFromPaste',
        data: text,
      })
    ) {
      mathfield.stopCoalescingUndo();
      mathfield.stopRecording();
      if (this.insert(mathfield.model, text)) {
        mathfield.model.contentDidChange({ inputType: 'insertFromPaste' });
        mathfield.startRecording();
        mathfield.snapshot('paste');
        requestUpdate(mathfield);
      }
      mathfield.startRecording();

      return true;
    }

    return false;
  }

  insert(model: _Model, text: string, options: InsertOptions = {}): boolean {
    const comment =
      options.insertionMode !== 'replaceAll' && isAutomaticRowComment(model);
    const event = { data: text, inputType: 'insertText' as const };
    if (comment) {
      if (
        !canInsertRowCommentText(model, text, options) ||
        (!options.silenceNotifications && !model.canApplyEdit(event))
      )
        return false;
    } else if (!model.contentWillChange(event)) return false;
    if (!options.insertionMode) options.insertionMode = 'replaceSelection';
    if (!options.selectionMode) options.selectionMode = 'placeholder';
    if (!options.format) options.format = 'auto';

    const { silenceNotifications } = model;
    if (options.silenceNotifications) model.silenceNotifications = true;

    const contentWasChanging = model.silenceNotifications;
    model.silenceNotifications = true;

    const restoreRootComment = comment
      ? preserveEmptyRootCommentContinuation(model)
      : undefined;

    //
    // Delete any selected items
    //
    if (
      options.insertionMode === 'replaceSelection' &&
      !model.selectionIsCollapsed
    )
      model.deleteAtoms(range(model.selection));
    else if (options.insertionMode === 'replaceAll') {
      model.root.setChildren([], 'body');
      model.position = 0;
    } else if (options.insertionMode === 'insertBefore')
      model.collapseSelection('backward');
    else if (options.insertionMode === 'insertAfter')
      model.collapseSelection('forward');

    const newAtoms = comment
      ? Array.from(text, (ch) => new TextAtom(ch === ' ' ? '\\ ' : '', ch, {}))
      : convertStringToAtoms(text, model.mathfield.context);
    // Some atoms may already have a style (for example if there was an
    // argument, i.e. the selection, that this was applied to).
    // So, don't apply style to atoms that are already styled, but *do*
    // apply it to newly created atoms that have no style yet.
    applyStyleToUnstyledAtoms(newAtoms, options.style);
    if (!newAtoms) return false;

    const cursor = model.at(model.position);
    const lastNewAtom = cursor.parent!.addChildrenAfter(newAtoms, cursor);

    restoreRootComment?.();

    // Prepare to dispatch notifications
    // (for selection changes, then content change)
    model.silenceNotifications = contentWasChanging;

    if (options.selectionMode === 'before') {
      // Do nothing: don't change the position.
    } else if (options.selectionMode === 'item')
      model.setSelection(model.anchor, model.offsetOf(lastNewAtom));
    else if (lastNewAtom) model.position = model.offsetOf(lastNewAtom);

    model.contentDidChange({ data: text, inputType: 'insertText' });

    model.silenceNotifications = silenceNotifications;

    return true;
  }
}

function convertStringToAtoms(s: string, context: ContextInterface): Atom[] {
  // If the string contains dollar signs, we need to preserve the math regions
  // and only escape special characters in text regions
  if (s.includes('$')) {
    const segments: string[] = [];
    let i = 0;
    let inMath = false;
    let currentSegment = '';

    while (i < s.length) {
      if (s[i] === '$') {
        // Check for $$
        if (i + 1 < s.length && s[i + 1] === '$') {
          // Process current text segment before switching modes
          if (!inMath && currentSegment) {
            segments.push(escapeTextModeCharacters(currentSegment));
            currentSegment = '';
          } else if (inMath && currentSegment) {
            segments.push(currentSegment);
            currentSegment = '';
          }
          segments.push('$$');
          inMath = !inMath;
          i += 2;
        } else {
          // Single $
          // Process current segment before switching modes
          if (!inMath && currentSegment) {
            segments.push(escapeTextModeCharacters(currentSegment));
            currentSegment = '';
          } else if (inMath && currentSegment) {
            segments.push(currentSegment);
            currentSegment = '';
          }
          segments.push('$');
          inMath = !inMath;
          i += 1;
        }
      } else {
        currentSegment += s[i];
        i += 1;
      }
    }

    // Process any remaining segment
    if (currentSegment) {
      if (inMath) segments.push(currentSegment);
      else segments.push(escapeTextModeCharacters(currentSegment));
    }

    return parseLatex(segments.join(''), { context, parseMode: 'text' });
  }

  // No dollar signs - escape all special characters as before
  return parseLatex(escapeTextModeCharacters(s), {
    context,
    parseMode: 'text',
  });
}

function escapeTextModeCharacters(s: string): string {
  const replacements: Record<string, string> = {
    '\\': '\\textbackslash ',
    '#': '\\#',
    '%': '\\%',
    '&': '\\&',
    '_': '\\_',
    '{': '\\textbraceleft ',
    '}': '\\textbraceright ',
    'lbrace': '\\textbraceleft ',
    'rbrace': '\\textbraceright ',
    '^': '\\textasciicircum ',
    '~': '\\textasciitilde ',
    '£': '\\textsterling ',
  };
  return s.replace(
    /\\|lbrace|rbrace|[#%&_{}^~£]/g,
    (match) => replacements[match]
  );
}

new TextModeEditor();
