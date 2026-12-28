import type { ModelState } from 'editor-model/types';
import type { _Model } from '../editor-model/model-private';

import type { Selection } from '../public/core-types';

export class UndoManager {
  // Maximum number of undo/redo states
  static readonly maximumDepth = 1000;

  private model: _Model;

  private recording = false;

  // Stack of undo/redo states.
  // The state pointed at by `index` represent the current state of
  // the model.
  // The one at `index - 1` is the last snapshot to be used for undo.
  private stack: ModelState[];

  // The current record in the undo/redo stack
  private index: number;

  // The last operation recorded. If the next operation is of the same
  // category (has the same "op" value), it gets coalesced with the previous
  // one.
  lastOp: string;

  constructor(model: _Model) {
    this.model = model;
    this.reset();
  }

  reset(): void {
    this.stack = [];
    this.index = -1;
    this.lastOp = '';
  }

  startRecording(): void {
    this.recording = true;
  }

  stopRecording(): void {
    this.recording = false;
  }

  canUndo(): boolean {
    return this.index - 1 >= 0;
  }

  canRedo(): boolean {
    return this.stack.length - 1 > this.index;
  }

  /** Call this to stop coalescing future ops, for example when the selection
   * changes
   */
  stopCoalescing(selection?: Selection): void {
    if (selection && this.index >= 0) {
      const current = this.stack[this.index];
      current.selection = selection;
      if (this.model.operationReturn || current.operationReturn !== undefined)
        current.operationReturn = this.model.operationReturnOffset;
    }
    this.lastOp = '';
  }

  undo(): boolean {
    if (!this.canUndo()) return false;

    const state = this.stack[this.index - 1];

    this.index -= 1;
    this.lastOp = '';

    this.model.setState(state, { silenceNotifications: false, type: 'undo' });

    return true;
  }

  redo(): boolean {
    if (!this.canRedo()) return false;

    const state = this.stack[this.index + 1];
    this.index += 1;
    this.lastOp = '';

    this.model.setState(state, { silenceNotifications: false, type: 'redo' });

    return true;
  }

  pop(): void {
    if (!this.canUndo()) return;
    this.stack.splice(this.index, this.stack.length - this.index);
    this.index -= 1;
  }

  /** Commit one structural edit using this native history. Restore both the
   * current model and the redo branch if the edit or its snapshot throws.
   * Selection observers run only after the complete edit has been recorded.
   */
  runStructuralTransaction(edit: () => void, snapshot: () => void): void {
    const before = structuredClone(this.model.getState());
    const stack = this.stack.map((state) => ({
      ...state,
      selection: structuredClone(state.selection),
    }));
    const index = this.index;
    const lastOp = this.lastOp;
    const silence = this.model.silenceNotifications;
    let committed = false;
    try {
      // Native deletion may have coalesced without recording its final state.
      // A structural command must undo to the actual input, not an older typed row.
      const current = this.stack[this.index];
      if (
        !current ||
        current.mode !== before.mode ||
        JSON.stringify(current.content) !== JSON.stringify(before.content)
      )
        this.snapshot();
      this.stopCoalescing(this.model.selection);
      // The transaction records the destination mode. Inferring it again
      // from the preceding glyph can create an extra undo entry after text.
      this.model.deferNotifications(
        { selection: true, preserveMode: true },
        () => {
          edit();
          snapshot();
          committed = true;
        }
      );
    } catch (error) {
      // A post-commit observer may itself edit the field. Do not overwrite it.
      if (!committed) {
        this.stack = stack;
        this.index = index;
        this.lastOp = lastOp;
        this.model.setState(before, { silenceNotifications: true });
      }
      throw error;
    } finally {
      this.model.silenceNotifications = silence;
    }
  }

  /**
   * Push a snapshot of the content and selection of the mathfield onto the
   * undo stack so that it can potentially be reverted to later.
   *
   * **Return** `true` if the undo state changed
   */
  snapshot(op?: string): boolean {
    if (!this.recording) return false;

    if (op && op === this.lastOp) this.pop();

    // Drop any entries that are part of the redo stack
    this.stack.splice(this.index + 1, this.stack.length - this.index - 1);

    // Add a new entry
    this.stack.push(this.model.getState());

    this.index += 1;

    // If we've reached the maximum number of undo operations, forget the
    // oldest one.
    if (this.stack.length > UndoManager.maximumDepth) {
      this.stack.shift();
      this.index -= 1;
    }

    this.lastOp = op ?? '';

    return true;
  }
}
