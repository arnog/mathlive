import type { AtomJson } from 'core/types';
import type { Offset, ParseMode, Selection } from 'public/core-types';

export type AnnounceVerb =
  | 'plonk'
  | 'focus'
  | 'replacement'
  | 'line'
  | 'move'
  | 'move up'
  | 'move down'
  | 'delete'
  | 'delete: numerator'
  | 'delete: denominator'
  | 'delete: root'
  | 'delete: superscript';

export type ModelState = {
  operationReturn?: Offset;
  content: AtomJson;
  selection: Selection;
  mode: ParseMode;
};

export type GetAtomOptions = {
  includeChildren?: boolean;
  /** If true, include 'first' atoms which are normally filtered out.
   * Useful for rendering when all atoms need selection state set. */
  includeFirstAtoms?: boolean;
};
