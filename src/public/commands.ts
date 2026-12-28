import type { Keys } from './types-utils';

import type {
  InsertOptions,
  ParseMode,
  Style,
  TabularEnvironment,
} from './core-types';
import type { Mathfield, Model } from './mathfield';

/**
 * How much of the formula should be spoken:
 * | | |
 * |---:|:---|
 * | `all` | the entire formula |
 * | `selection` | the selection portion of the formula |
 * | `left` | the element to the left of the selection |
 * | `right` | the element to the right of the selection |
 * | `group` | the group (numerator, root, etc..) the selection is in |
 * | `parent` | the parent of the selection |
 *
 * @category Speech
 */
export type SpeechScope =
  'all' | 'selection' | 'left' | 'right' | 'group' | 'parent';

// @revisit: maybe a command attribute instead?
/**
 * To perform editing commands on a mathfield, use {@linkcode MathfieldElement.executeCommand} with the commands below.
 *
 * ```ts
 * const mf = document.getElementById('mathfield');
 * mf.executeCommand('selectAll');
 * mf.executeCommand('copyToClipboard');
 * ```
 *
 * Some commands require an argument, for example to insert a character:
 *
 * ```ts
 * mf.executeCommand('insert("x")' });
 * ```
 *
 * The argument can be specified in parentheses after the command name, or
 *  using an array:
 *
 * ```ts
 * mf.executeCommand(['switchMode', 'latex']);
 * // Same as mf.executeCommand('switchMode("latex")');
 * ```
 *
 * Commands (and `executeCommand()`) return true if they resulted in a dirty
 * state.
 * @category Editing Commands
 * @command executeCommand
 */
export interface Commands {
  /**
   * @category Undo/Redo
   */
  undo: (mathfield: Mathfield) => boolean;
  /**
   * @category Undo/Redo
   */
  redo: (mathfield: Mathfield) => boolean;

  /**
   * Perform a command and include interactive feedback such as sound and
   * haptic feedback.
   *
   * This is useful to simulate user interaction, for example for commands
   * from the virtual keyboard
   */
  performWithFeedback: (mathfield: Mathfield, command: string) => boolean;

  /** Dispatch a custom event on the host (mathfield) */
  dispatchEvent: (
    mathfield: Mathfield,
    name: string,
    detail: number
  ) => boolean;

  commit: (mathfield: Mathfield) => boolean;

  /**
   * @category Auto-complete
   */
  complete: (mathfield: Mathfield) => boolean;
  /**
   * @category Auto-complete
   */
  nextSuggestion: (mathfield: Mathfield) => boolean;
  /**
   * @category Auto-complete
   */
  previousSuggestion: (mathfield: Mathfield) => boolean;

  /**
   * @category Clipboard
   */
  copyToClipboard: (mathfield: Mathfield) => boolean;
  /**
   * @category Clipboard
   */
  cutToClipboard: (mathfield: Mathfield) => boolean;
  /**
   * @category Clipboard
   */
  pasteFromClipboard: (mathfield: Mathfield) => boolean;

  /**
   * @category Scrolling
   */
  scrollIntoView: (mathfield: Mathfield) => boolean;
  /**
   * @category Scrolling
   */
  scrollToStart: (mathfield: Mathfield) => boolean;
  /**
   * @category Scrolling
   */
  scrollToEnd: (mathfield: Mathfield) => boolean;

  toggleContextMenu: (mathfield: Mathfield) => boolean;
  toggleKeystrokeCaption: (mathfield: Mathfield) => boolean;

  toggleVirtualKeyboard: (mathfield: Mathfield) => boolean;
  showVirtualKeyboard: (mathfield: Mathfield) => boolean;
  hideVirtualKeyboard: (mathfield: Mathfield) => boolean;

  plonk: (mathfield: Mathfield) => boolean;

  switchMode: (mathfield: Mathfield, mode: ParseMode) => boolean;
  insert: (mathfield: Mathfield, s: string, options: InsertOptions) => boolean;
  insertDecimalSeparator: (mathfield: Mathfield) => boolean;
  typedText: (
    text: string,
    options: {
      /** If true, the mathfield will be focused */
      focus: boolean;
      /** If true, provide audio and haptic feedback */
      feedback: boolean;
      /** If true, generate some synthetic
       * keystrokes (useful to trigger inline shortcuts, for example).
       */
      simulateKeystroke: boolean;
    }
  ) => boolean;

  speak: (
    mathfield: Mathfield,
    /** {@inheritDoc SpeechScope} */
    scope: SpeechScope,
    options: {
      /**
       * In addition to speaking the requested portion of the formula,
       * visually highlight it as it is read (read aloud functionality)
       */
      withHighlighting: boolean;
    }
  ) => boolean;

  /**
   * @category Prompt
   */
  insertPrompt: (
    mathfield: Mathfield,
    id?: string,
    options?: InsertOptions
  ) => boolean;

  /**
   * @category Array
   */
  addRowAfter: (model: Model) => boolean;
  /** Insert a complete pair before the active alignedat pair (maximum four). */
  addColumnPairBefore: (model: Model) => boolean;
  /** Insert a complete pair after the active alignedat pair (maximum four). */
  addColumnPairAfter: (model: Model) => boolean;
  /** Remove the active alignedat pair and contents; retain at least one pair. */
  removeColumnPair: (model: Model) => boolean;
  /** Clear the active alignedat cell, preserving its structural slot. */
  clearArrayCell: (model: Model) => boolean;
  /** Continue a chosen alignedat lane or a supported natural equation/logical chain.
   * Optional experimental keyboard policy; mid-cell splitting is separate.
   * @category Array
   */
  continueAlignedRow: (model: Model) => boolean;
  /** Move to the first cell of the next existing pair on the same alignedat row.
   * Math context only; refuses inner structures and transient rows.
   * Native text-zone Tab and host-focus behavior remain unchanged.
   * @category Array
   */
  moveToNextAlignmentGroup: (model: Model) => boolean;
  /** Move to the first cell of the previous existing pair on the same row.
   * @category Array
   */
  moveToPreviousAlignmentGroup: (model: Model) => boolean;
  /** Split the active alignedat cell suffix and later mathematical cells into a row.
   * The original row retains its dedicated comment group. One native undo step.
   * @category Array
   */
  splitAlignedRow: (model: Model) => boolean;
  /** Remove a generated continuation prefix, then cancel its wholly empty row.
   * Refuses authored/imported rows or continuations changed by other edits.
   * @category Array
   */
  backspaceAlignedRow: (model: Model) => boolean;
  /** Replace the relation in an untouched generated row, preserving its lane.
   * Compatible relation family only; no authored prefix is rewritten.
   * @category Array
   */
  replaceAlignedPrefix: (model: Model, relation: string) => boolean;
  /** Move an untouched generated prefix along an existing declared logical/relation path.
   * Root uses the actual first-cell start; ambiguous/authored paths abstain.
   * @category Array
   */
  moveAlignedContinuation: (
    model: Model,
    direction: 'deeper' | 'parent'
  ) => boolean;
  /** Keep an empty generated continuation as a centered root row.
   * @category Array
   */
  centerAlignedContinuation: (model: Model) => boolean;
  /** Set up to 4096 UTF-16 code units of literal single-line comment text.
   * Requires a collapsed caret. Supports eligible root expressions, inline row
   * comments and empty or text-only final alignedat pairs. Adds no columns.
   * Empty text clears this row's comment, preserving the authored pair.
   * @category Array
   */
  setRowComment: (model: Model, text: string) => boolean;
  /** Enter/create the dedicated final literal text pair after the last math axis. @category Array */
  enterRowComment: (model: Model) => boolean;
  /** Switch between the current mathematical row and its comment. @category Array */
  toggleRowComment: (model: Model) => boolean;
  /** Toggle a block separator after the current row or column of an array. @category Array */
  toggleArraySeparator: (model: Model, direction: 'row' | 'column') => boolean;
  /** Join the next compatible row at the current mathematical end. @category Array */
  deleteAlignedBoundary: (model: Model) => boolean;
  /** Select the whole current row, including its comment. @category Selection */
  selectRow: (model: Model) => boolean;
  /** Group selected complete equations in a native cases environment. @category Array */
  convertToCases: (model: Model) => boolean;
  /** Move to the first mathematical cell, or field start. @category Selection */
  moveToRowStart: (model: Model) => boolean;
  /** Move to the last mathematical atom, or field end. @category Selection */
  moveToRowEnd: (model: Model) => boolean;
  /** Extend to the start of the current row. @category Selection */
  extendToRowStart: (model: Model) => boolean;
  /** Extend to the end of the current row. @category Selection */
  extendToRowEnd: (model: Model) => boolean;
  /** Return from the text pair to the last mathematical axis, retaining text. @category Array */
  leaveRowComment: (model: Model) => boolean;
  /** Remove a genuinely empty comment and return to the math content end. @category Array */
  removeEmptyRowComment: (model: Model) => boolean;
  /** Keep the whole comment on its row and continue the last declared math axis. @category Array */
  continueRowComment: (model: Model) => boolean;
  /**
   * @category Array
   */
  addColumnAfter: (model: Model) => boolean;
  /**
   * @category Array
   */
  addRowBefore: (model: Model) => boolean;
  /**
   * @category Array
   */
  addColumnBefore: (model: Model) => boolean;
  /**
   * @category Array
   */
  removeRow: (model: Model) => boolean;
  /**
   * @category Array
   */
  removeColumn: (model: Model) => boolean;
  /**
   * Change the environment and its delimiters without folding cells or
   * dropping separators. Returns false for incompatible targets, including
   * alignedat, which requires explicitly declared column pairs.
   * @category Array
   */
  setEnvironment: (model: Model, environment: TabularEnvironment) => boolean;
  /**
   * @category Deleting
   */
  deleteAll: (model: Model) => boolean;

  /**
   * @category Deleting
   */
  deleteForward: (model: Model) => boolean;

  /**
   * @category Deleting
   */
  deleteBackward: (model: Model) => boolean;

  /**
   * @category Deleting
   */
  deleteNextWord: (model: Model) => boolean;

  /**
   * @category Deleting
   */
  deletePreviousWord: (model: Model) => boolean;
  /**
   * @category Deleting
   */
  deleteToGroupStart: (model: Model) => boolean;
  /**
   * @category Deleting
   */
  deleteToGroupEnd: (model: Model) => boolean;
  /**
   * @category Deleting
   */
  deleteToMathFieldStart: (model: Model) => boolean;
  /**
   * @category Deleting
   */
  deleteToMathFieldEnd: (model: Model) => boolean;

  /**
   * @category Selection
   */
  moveToOpposite: (model: Model) => boolean;
  /**
   * @category Selection
   */
  moveBeforeParent: (model: Model) => boolean;
  /**
   * @category Selection
   */
  moveAfterParent: (model: Model) => boolean;
  /**
   * @category Selection
   */
  moveToNextPlaceholder: (model: Model) => boolean;
  /**
   * @category Selection
   */
  moveToPreviousPlaceholder: (model: Model) => boolean;
  /**
   * @category Selection
   */
  moveToNextChar: (model: Model) => boolean;
  /**
   * @category Selection
   */
  moveToPreviousChar: (model: Model) => boolean;
  /**
   * @category Selection
   */
  moveUp: (model: Model) => boolean;
  /**
   * @category Selection
   */
  moveDown: (model: Model) => boolean;
  /**
   * @category Selection
   */
  moveToNextWord: (model: Model) => boolean;
  /**
   * @category Selection
   */
  moveToPreviousWord: (model: Model) => boolean;

  /**
   * @category Selection
   */
  moveToGroupStart: (model: Model) => boolean;
  /**
   * @category Selection
   */
  moveToGroupEnd: (model: Model) => boolean;
  /**
   * @category Selection
   */
  moveToNextGroup: (model: Model) => boolean;
  /**
   * @category Selection
   */
  moveToPreviousGroup: (model: Model) => boolean;
  /**
   * @category Selection
   */
  moveToMathfieldStart: (model: Model) => boolean;
  /**
   * @category Selection
   */
  moveToMathfieldEnd: (model: Model) => boolean;
  /**
   * @category Selection
   */
  moveToSuperscript: (model: Model) => boolean;
  /**
   * @category Selection
   */
  moveToSubscript: (model: Model) => boolean;

  /**
   * @category Selection
   */
  selectGroup: (model: Model) => boolean;
  /**
   * @category Selection
   */
  selectAll: (model: Model) => boolean;
  /**
   * @category Selection
   */
  extendSelectionForward: (model: Model) => boolean;
  /**
   * @category Selection
   */
  extendSelectionBackward: (model: Model) => boolean;
  /**
   * @category Selection
   */
  extendToNextWord: (model: Model) => boolean;
  /**
   * @category Selection
   */
  extendToPreviousWord: (model: Model) => boolean;
  /**
   * @category Selection
   */
  extendSelectionUpward: (model: Model) => boolean;
  /**
   * @category Selection
   */
  extendSelectionDownward: (model: Model) => boolean;
  /**
   * @category Selection
   */
  extendToNextBoundary: (model: Model) => boolean;
  /**
   * @category Selection
   */
  extendToPreviousBoundary: (model: Model) => boolean;
  /**
   * @category Selection
   */
  extendToGroupStart: (model: Model) => boolean;
  /**
   * @category Selection
   */
  extendToGroupEnd: (model: Model) => boolean;
  /**
   * @category Selection
   */
  extendToMathFieldStart: (model: Model) => boolean;
  /**
   * @category Selection
   */
  extendToMathFieldEnd: (model: Model) => boolean;

  applyStyle: (mathfield: Mathfield, style: Style) => boolean;
}

/**  @category Editing Commands */
export type Selector = Keys<Commands>;
