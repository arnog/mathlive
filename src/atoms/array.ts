import {
  continuationFamily,
  isContinuationCommand,
  isLogicalConnector,
  isDefinition,
  describeAxisOrder,
  axisOrderBounds,
} from '../common/continuation-roles';
import { MAX_LATEX_INPUT_LENGTH } from '../core/latex-limits';
import type {
  MathstyleName,
  Dimension,
  Environment,
  ParseMode,
} from '../public/core-types';

import { Atom, isCellBranch, isNamedBranch } from '../core/atom-class';
import { Box } from '../core/box';
import { VBox, VBoxElementAndShift } from '../core/v-box';
import { makeLeftRightDelim } from '../core/delimiters';
import { Context } from '../core/context';
import { joinLatex } from '../core/tokenizer';
import { AXIS_HEIGHT, BASELINE_SKIP } from '../core/font-metrics';
import { convertDimensionToEm } from '../core/registers-utils';

import { systemLaneLayout } from './system-layout';
import { applyInterBoxSpacing } from '../core/inter-box-spacing';
import { rootCommentPadding, spacingWidth } from './root-layout';
import { inlineRowComment } from './root-comment';
import { PlaceholderAtom } from './placeholder';
import { isMatrixEnvironment } from '../latex-commands/environment-types';
import type { AtomJson, Branch, ToLatexOptions } from 'core/types';

export type ColumnFormat =
  | {
      // A regular content column, with the specified alignment.
      // 'm' is a special alignment for multline: left on first row, right on last
      // row, centered otherwise
      align: 'l' | 'c' | 'r' | 'm';
    }
  | {
      // The width of a gap between columns, or a LaTeX expression between columns
      gap: number | readonly Atom[];
    }
  | {
      // A rule (line) separating columns
      separator: 'solid' | 'dashed';
    };

/** Source-native centered gathered rows inherit the surrounding math style.
 * Legacy one-column arrays remain readable with their authored array style.
 */
function rootColumnAlignment(
  environment: Environment,
  columns: readonly ColumnFormat[]
): 'l' | 'c' | undefined {
  if (
    environment === 'array' &&
    columns.length === 1 &&
    'align' in columns[0] &&
    (columns[0].align === 'l' || columns[0].align === 'c')
  )
    return columns[0].align;
  if (
    environment === 'gathered' &&
    columns.length === 3 &&
    'gap' in columns[0] &&
    columns[0].gap === 0.25 &&
    'align' in columns[1] &&
    columns[1].align === 'c' &&
    'gap' in columns[2] &&
    columns[2].gap === 0
  )
    return 'c';
  return undefined;
}

export type ColSeparationType =
  // | 'align'
  // | 'alignat'
  // | 'gather'
  | 'small'
  // | 'CD'
  | undefined;

/** Recognize the bounded native relation or complete standard logical macro. */
export function isContinuationPrefixJson(json: AtomJson | undefined): boolean {
  if (!json) return false;
  if (json.type === 'mrel') {
    // Native \\implies is a relation symbol, unlike the default iff macro.
    if (json.command === '\\implies') return json.value === '⟹';
    return isContinuationCommand(json.command || json.value || '');
  }
  if (json.type === 'macro' && isDefinition(json.command)) {
    // The standard definition macro expands to {\mathop{\char"2254}}.
    // A user macro with the same name must not acquire this role.
    const group = json.body?.[0],
      op = group?.body?.[0],
      glyph = op?.body?.[0];
    return (
      json.body?.length === 1 &&
      group?.type === 'group' &&
      group.body?.length === 1 &&
      op?.type === 'mop' &&
      op.command === '\\mathop' &&
      op.body?.length === 1 &&
      glyph?.type === 'mord' &&
      glyph.command === '\\char' &&
      glyph.args?.[0]?.number === 0x2254
    );
  }
  if (json.type !== 'macro' || !['\\iff', '\\implies'].includes(json.command))
    return false;
  const body = Array.isArray(json.body)
    ? json.body.filter((a: AtomJson) => a?.type !== 'first')
    : undefined;
  return (
    Array.isArray(body) &&
    body.length === 3 &&
    body[0]?.type === 'spacing' &&
    body[0].command === '\\;' &&
    body[2]?.type === 'spacing' &&
    body[2].command === '\\;' &&
    body[1]?.type === 'mrel' &&
    body[1].command ===
      (json.command === '\\iff'
        ? '\\Longleftrightarrow'
        : '\\Longrightarrow') &&
    body[1].value === (json.command === '\\iff' ? '⟺' : '⟹')
  );
}

/** Native undo state for one transient continuation. Never mathematical content. */
export type GeneratedContinuation = {
  version: 1;
  row: number;
  col: number;
  phase: 'prefix' | 'empty';
  root?: boolean;
  /** Native one-column mathematical root stack; never an inserted operator. */
  rootBlock?: true;
  returnTarget?: { row: number; col: number; index: number };
  returnOuter?: true;
  prefix: AtomJson;
  returnIndex: number;
  commentCaret?: { col: number; index: number; mode: 'text' | 'math' };
  returnCol?: number;
  returnAxisCol?: number;
  inferredInitial?: boolean;
  lanePrefixes?: { col: number; prefix: AtomJson }[];
  /** Choices within the actual preceding nested alignment group of a root row. */
  rootLanePrefixes?: { col: number; prefix: AtomJson }[];
  returnCell: string;
  /** Optional bounded provenance for a math cell sharing an inline annotation.
   * Compared against actual native math; never used to generate/export content.
   */
  returnMathCell?: string;
};

export type ArrayAtomConstructorOptions = {
  isRoot?: boolean;
  generatedContinuation?: GeneratedContinuation;
  continuationOrigin?: GeneratedContinuation;
  continuationOrigins?: GeneratedContinuation[];
  /** Internal native construction/history; LaTeX parsing retains TeX trailing-row behavior. */
  preserveRows?: boolean;

  mathstyleName?: MathstyleName;

  colSeparationType?: ColSeparationType;
  leftDelim?: string;
  rightDelim?: string;
  // A multiplication factor applied to the spacing between rows and columns
  arraystretch?: number;
  // The spacing between columns
  arraycolsep?: number;

  columns?: ColumnFormat[];
  minColumns?: number;
  maxColumns?: number;
  minRows?: number;
  maxRows?: number;

  displayEquationNumber?: boolean;

  classes?: string[];
};

export type ArrayRow = {
  cells: Box[];
  height: number;
  depth: number;
  pos: number;
};

/**
 * Normalize cells:
 * - ensure the array of cells is dense (not sparse)
 * - fold rows that overflow (longer than maximum number of columns)
 * - ensure each cell begins with a `first` atom
 * - ensure the minimum/maximum number of cells is respected
 * - remove last row if empty (TeX behavior)
 */

function normalizeCells(
  atom: ArrayAtom,
  cells: (readonly Atom[])[][],
  options: {
    columns: readonly ColumnFormat[];
    minColumns: number;
    minRows: number;
    maxRows: number;
    preserveRows?: boolean;
  }
): (readonly Atom[])[][] {
  //
  // 1/
  // - Fold the array so that there are no more columns of content than
  // there are columns prescribed by the column format.
  // - Fill rows that have fewer cells than expected with empty cells
  // - Ensure that all the cells have a `first` atom.
  //

  // The number of column is determined by the colFormat
  let maxColCount = 0;
  for (const colSpec of options.columns)
    if ('align' in colSpec) maxColCount += 1;
  maxColCount = Math.max(maxColCount, options.minColumns);

  // Actual number of columns (at most `maxColCount`)
  let colCount = 0;
  const rows: (readonly Atom[])[][] = [];

  for (const row of cells) {
    colCount = Math.max(colCount, Math.min(row.length, maxColCount));
    let colIndex = 0;
    while (colIndex < row.length) {
      const newRow: (readonly Atom[])[] = [];
      const lastCol = Math.min(row.length, colIndex + maxColCount);
      while (colIndex < lastCol) {
        newRow.push(normalizeCell(row[colIndex], atom.mode));
        colIndex += 1;
      }

      if (newRow.length < options.minColumns) {
        while (newRow.length < options.minColumns)
          newRow.push([new Atom({ type: 'first', mode: atom.mode })]);
      }

      rows.push(newRow);
    }
  }

  //
  // 2/ If the last row is empty, ignore it (TeX behavior)
  // (unless there's only one row)
  //
  if (
    !options.preserveRows &&
    !atom.isMultiline &&
    rows.length > 1 &&
    rows[rows.length - 1].length === 1 &&
    isEmptyCell(rows[rows.length - 1][0])
  )
    rows.pop();

  //
  // 3/ Fill out any missing cells
  //
  const result: (readonly Atom[])[][] = [];
  for (const row of rows) {
    if (row.length !== colCount) {
      for (let i = row.length; i < colCount; i++) {
        if (atom.isMultiline)
          row.push([new Atom({ type: 'first', mode: atom.mode })]);
        else {
          row.push([
            new Atom({ type: 'first', mode: atom.mode }),
            new PlaceholderAtom(),
          ]);
        }
      }
    }
    result.push(row);
  }

  //
  // 4/ Set the `parent` and `treeBranch` for each cell
  //
  let rowIndex = 0;
  let colIndex = 0;
  for (const row of result) {
    colIndex = 0;
    for (const cell of row) {
      for (const element of cell) {
        element.parent = atom;
        element.parentBranch = [rowIndex, colIndex];
      }
      colIndex += 1;
    }
    rowIndex += 1;
  }

  atom.isDirty = true;

  return result;
}

function isEmptyMultilineCell(cell: readonly Atom[]): boolean {
  return cell.length > 0 && cell.every((atom) => atom.type === 'first');
}

function makeEmptyLineAnchor(
  cell: readonly Atom[],
  context: Context,
  metrics: { height: number; depth: number }
): Box {
  const marker = new Box(null, { classes: 'ML__empty-line-anchor' });
  const idSource = cell[0];
  if (idSource) {
    if (!idSource.id) idSource.id = context.makeID();
    marker.atomID = idSource.id;
  }
  marker.setStyle('display', 'inline-block');
  marker.setStyle('width', 0);
  marker.setStyle('position', 'relative');
  marker.setStyle('height', Math.max(0, metrics.height + metrics.depth), 'em');
  marker.setStyle('vertical-align', -metrics.depth, 'em');
  marker.height = metrics.height;
  marker.depth = metrics.depth;

  const caretAtom = cell.find((atom) => atom.caret);
  if (caretAtom?.caret) marker.caret = caretAtom.caret;
  if (cell.some((atom) => atom.isSelected)) marker.selected(true);

  return marker;
}

function normalizeCell(
  cell: readonly Atom[],
  mode: ParseMode
): readonly Atom[] {
  if (cell.length === 0) return [new Atom({ type: 'first', mode })];
  if (cell[0].type !== 'first')
    return [new Atom({ type: 'first', mode }), ...cell];
  console.assert(!cell.slice(1).some((x) => x.type === 'first'));
  return cell;
}

function isEmptyCell(cell: readonly Atom[]): boolean {
  return cell.length === 1 && cell[0].type === 'first';
}

// See http://ctan.math.utah.edu/ctan/tex-archive/macros/latex/base/lttab.dtx
export class ArrayAtom extends Atom {
  environmentName: Environment;
  // A suggestion becomes an origin when the user writes in its row.
  // Keep the existing history keys, but never hold both states at once.
  private continuation?: {
    kind: 'generatedContinuation' | 'continuationOrigin';
    value: GeneratedContinuation;
  };
  private _rowOrigins = new Map<number, GeneratedContinuation>();
  rowContinuationOrigin(
    row: number,
    col: number
  ): GeneratedContinuation | undefined {
    const origin = this._rowOrigins.get(row);
    return origin?.col === col ? origin : undefined;
  }
  rememberRowContinuation(origin: GeneratedContinuation): void {
    if (this.validStoredOrigin(origin)) {
      this._rowOrigins.set(origin.row, structuredClone(origin));
      super.isDirty = true;
    }
  }
  private rebaseRowOrigins(row: number, removing: boolean): void {
    const stored = [...this._rowOrigins.values()];
    this._rowOrigins.clear();
    for (const origin of stored) {
      if (origin.row === row || (removing && origin.row === row + 1)) continue;
      const next = {
        ...origin,
        row: origin.row > row ? origin.row + (removing ? -1 : 1) : origin.row,
      };
      this._rowOrigins.set(next.row, next);
    }
  }
  get continuationOrigin(): GeneratedContinuation | undefined {
    return this.continuation?.kind === 'continuationOrigin'
      ? this.continuation.value
      : undefined;
  }
  private invalidateContinuation(clearStored = true): void {
    this.continuation = undefined;
    if (clearStored) this._rowOrigins.clear();
  }

  get generatedContinuation(): GeneratedContinuation | undefined {
    return this.continuation?.kind === 'generatedContinuation'
      ? this.continuation.value
      : undefined;
  }
  set generatedContinuation(value: GeneratedContinuation | undefined) {
    if (!value) this._rowOrigins.clear();
    this.continuation = value
      ? { kind: 'generatedContinuation', value: structuredClone(value) }
      : undefined;
    // Metadata belongs to native history too. Invalidate cached ancestor JSON
    // without treating this explicit state assignment as an authored edit.
    super.isDirty = true;
  }

  // Editing ends the currently-empty state but retains a history-safe origin.
  // Structure changes and prefix edits explicitly invalidate that origin.
  set isDirty(dirty: boolean) {
    if (dirty) {
      // A centered continuation can become written and later empty again.
      // Keep only the origin anchored to a real, unchanged preceding group.
      const pending = this.generatedContinuation;
      if (pending) {
        this.continuation =
          !pending.root || pending.rootLanePrefixes?.length
            ? { kind: 'continuationOrigin', value: pending }
            : undefined;
      }
      let origin = this.continuationOrigin;
      if (origin?.root) {
        if (!this.validRootLanePrefixes(origin)) this.continuation = undefined;
        // A root operand is never a replacement for a generated operator.
        origin = undefined;
      }
      const cell = origin ? this._rows?.[origin.row]?.[origin.col] : undefined;
      const typedPrefix = cell?.[1],
        previous = origin
          ? this._rows?.[origin.row - 1]?.[origin.returnCol ?? origin.col]
          : undefined,
        previousMath = previous
          ? (inlineRowComment(this, previous)?.math ?? previous)
          : undefined,
        family = continuationFamily;
      if (
        origin?.phase === 'empty' &&
        cell?.length === 2 &&
        typedPrefix &&
        isContinuationPrefixJson(typedPrefix.toJson()) &&
        family(typedPrefix.toJson()) === family(origin.prefix) &&
        previous?.[origin.returnIndex] &&
        (origin.returnMathCell !== undefined
          ? previousMath &&
            origin.returnIndex < previousMath.length &&
            Atom.serialize(previousMath, { defaultMode: 'math' }) ===
              origin.returnMathCell
          : Atom.serialize(previous, { defaultMode: 'math' }) ===
            origin.returnCell)
      ) {
        origin = {
          ...origin,
          phase: 'prefix',
          prefix: structuredClone(typedPrefix.toJson()),
          lanePrefixes: origin.lanePrefixes?.map((lane) =>
            lane.col === origin!.col
              ? { col: lane.col, prefix: structuredClone(typedPrefix.toJson()) }
              : lane
          ),
        };
        this.continuation = { kind: 'continuationOrigin', value: origin };
      }
      if (
        origin?.phase === 'prefix' &&
        cell &&
        cell.length > 1 &&
        JSON.stringify(cell[1].toJson()) !== JSON.stringify(origin.prefix)
      )
        this.continuation = undefined;
    }
    super.isDirty = dirty;
    if (dirty) {
      for (const [row, origin] of this._rowOrigins)
        if (!this.validStoredOrigin(origin)) this._rowOrigins.delete(row);
    }
  }

  /** True if the environment is multiline. In a multiline environment,
   * pressing return automatically creates a new row. In non-multiline
   * environments, pressing alt+return creates a new row.
   */
  get isMultiline(): boolean {
    const env = this.environmentName;
    return [
      'lines',
      'multline',
      'multline*',
      'align',
      'split',
      'gather',
      'gathered',
    ].includes(env);
  }

  // The array is a 2D array of cells, each cell being an array of atoms
  private _rows: (undefined | readonly Atom[])[][];

  rowGaps: readonly Dimension[];
  // Indices of rows preceded by an internal TeX horizontal rule.
  rowLines: readonly number[] = [];
  arraystretch?: number;
  arraycolsep?: number;
  colSeparationType?: ColSeparationType;
  leftDelim?: string;
  rightDelim?: string;
  mathstyleName?: MathstyleName;

  colFormat: readonly ColumnFormat[];
  minColumns: number;
  minRows: number;
  maxRows: number;

  // Additional classes when rendering the array
  classes: string[];

  constructor(
    envName: Environment,
    array: (readonly Atom[])[][],
    rowGaps: readonly Dimension[],
    options: Readonly<ArrayAtomConstructorOptions> = {}
  ) {
    super({ type: 'array', isRoot: options.isRoot });
    this.environmentName = envName;

    if (options.columns) {
      if (options.columns.length === 0) this.colFormat = [{ align: 'l' }];
      else this.colFormat = [...options.columns];
    } else {
      if (options.minColumns) {
        // Repeat {align: 'l'} as many times as minColumns
        const columns: ColumnFormat[] = [];
        for (let i = 0; i < options.minColumns; i++)
          columns.push({ align: 'l' });
        this.colFormat = columns;
      } else {
        // In TeX definition, if no columns are specified, a maximum of
        // 10 left-aligned columns is assumed

        this.colFormat = [
          { align: 'l' },
          { align: 'l' },
          { align: 'l' },
          { align: 'l' },
          { align: 'l' },
          { align: 'l' },
          { align: 'l' },
          { align: 'l' },
          { align: 'l' },
          { align: 'l' },
        ];
      }
    }

    this.minColumns = options.minColumns ?? 1;
    this.minRows = options.minRows ?? 1;
    this.maxRows = options.maxRows ?? Infinity;

    this._rows = normalizeCells(this, array, {
      columns: this.colFormat,
      minColumns: this.minColumns,
      minRows: this.minRows,
      maxRows: this.maxRows,
      preserveRows: options.preserveRows,
    });

    this.rowGaps = rowGaps;

    if (options.arraycolsep !== undefined)
      this.arraycolsep = options.arraycolsep;
    this.colSeparationType = options.colSeparationType;
    // Default \arraystretch from lttab.dtx
    if (options.arraystretch !== undefined)
      this.arraystretch = options.arraystretch;

    if (options.mathstyleName) this.mathstyleName = options.mathstyleName;
    if (options.leftDelim) this.leftDelim = options.leftDelim;
    if (options.rightDelim) this.rightDelim = options.rightDelim;

    this.classes = options.classes ?? [];
    const pending = options.generatedContinuation ?? options.continuationOrigin;
    if (this.validContinuation(pending)) {
      this.continuation = {
        kind: options.generatedContinuation
          ? 'generatedContinuation'
          : 'continuationOrigin',
        value: structuredClone(pending),
      };
    }
    if (
      Array.isArray(options.continuationOrigins) &&
      options.continuationOrigins.length <= this.rowCount
    ) {
      for (const origin of options.continuationOrigins) {
        if (this.validStoredOrigin(origin) && !this._rowOrigins.has(origin.row))
          this._rowOrigins.set(origin.row, structuredClone(origin));
      }
    }
  }

  private validRootLanePrefixes(pending: GeneratedContinuation): boolean {
    const lanes = pending.rootLanePrefixes;
    if (lanes === undefined) return true;
    const previous = this.getCell(pending.row - 1, pending.returnCol ?? 0),
      group = previous?.[pending.returnIndex],
      target = pending.returnTarget;
    if (
      !pending.root ||
      !pending.rootBlock ||
      !target ||
      !(group instanceof ArrayAtom) ||
      group.environmentName !== 'alignedat' ||
      group.colCount > 8 ||
      !group.getCell(target.row, target.col)?.[target.index] ||
      !Array.isArray(lanes) ||
      !lanes.length ||
      lanes.length > axisOrderBounds.mathAxes ||
      describeAxisOrder(lanes.map((lane) => continuationFamily(lane?.prefix)))
        .kind !== 'ordered' ||
      typeof pending.returnCell !== 'string' ||
      pending.returnCell.length > MAX_LATEX_INPUT_LENGTH ||
      Atom.serialize(previous, { defaultMode: 'math' }) !== pending.returnCell
    )
      return false;
    const family = continuationFamily;
    return Array.from(lanes).every((lane, i) => {
      if (
        !Number.isInteger(lane?.col) ||
        lane.col < 1 ||
        lane.col % 2 !== 1 ||
        lane.col >= group.colCount ||
        (i > 0 && lane.col <= lanes[i - 1].col) ||
        !isContinuationPrefixJson(lane.prefix) ||
        JSON.stringify(lane.prefix).length > MAX_LATEX_INPUT_LENGTH
      )
        return false;
      let found = false;
      for (let row = 0; row <= target.row; row++) {
        const actual = group.getCell(row, lane.col);
        const first = actual
          ? (inlineRowComment(group, actual)?.math ?? actual)[1]
          : undefined;
        if (!first) continue;
        if (
          !isContinuationPrefixJson(first.toJson()) ||
          family(first.toJson()) !== family(lane.prefix)
        )
          return false;
        found = true;
      }
      return found;
    });
  }

  private validContinuation(
    pending: GeneratedContinuation | undefined
  ): pending is GeneratedContinuation {
    return (
      (this.environmentName === 'alignedat' ||
        (pending?.rootBlock === true &&
          pending.root === true &&
          rootColumnAlignment(this.environmentName, this.colFormat) !==
            undefined &&
          this.rowCount > 0 &&
          this.colCount === 1)) &&
      pending?.version === 1 &&
      Number.isInteger(pending.row) &&
      pending.row > 0 &&
      pending.row < this.rowCount &&
      Number.isInteger(pending.col) &&
      pending.col >= 0 &&
      (pending.root === undefined || typeof pending.root === 'boolean') &&
      (pending.rootBlock === undefined ||
        (pending.rootBlock === true &&
          rootColumnAlignment(this.environmentName, this.colFormat) !==
            undefined)) &&
      (pending.returnOuter === undefined ||
        (pending.rootBlock === true && pending.returnOuter === true)) &&
      (pending.returnTarget === undefined ||
        (pending.rootBlock === true &&
          pending.returnTarget !== null &&
          typeof pending.returnTarget === 'object' &&
          !Array.isArray(pending.returnTarget) &&
          (['row', 'col', 'index'] as const).every(
            (key) =>
              Number.isInteger(pending.returnTarget![key]) &&
              pending.returnTarget![key] >= 0
          ))) &&
      (pending.root
        ? pending.col === 0 && pending.phase === 'empty'
        : pending.col % 2 === 1) &&
      pending.col < this.colCount &&
      (pending.commentCaret === undefined ||
        (pending.commentCaret != null &&
          Number.isInteger(pending.commentCaret.col) &&
          pending.commentCaret.col >= 0 &&
          pending.commentCaret.col < this.colCount &&
          Number.isInteger(pending.commentCaret.index) &&
          pending.commentCaret.index >= 0 &&
          ['math', 'text'].includes(pending.commentCaret.mode))) &&
      Number.isInteger(pending.returnIndex) &&
      pending.returnIndex >= 0 &&
      (pending.returnCol === undefined ||
        (Number.isInteger(pending.returnCol) &&
          pending.returnCol >= 0 &&
          pending.returnCol < this.colCount)) &&
      (pending.returnAxisCol === undefined ||
        (Number.isInteger(pending.returnAxisCol) &&
          (pending.rootBlock
            ? pending.returnAxisCol === 0
            : pending.returnAxisCol > 0 &&
              pending.returnAxisCol < this.colCount &&
              pending.returnAxisCol % 2 === 1))) &&
      (pending.inferredInitial === undefined ||
        typeof pending.inferredInitial === 'boolean') &&
      (pending.lanePrefixes === undefined ||
        (Array.isArray(pending.lanePrefixes) &&
          pending.lanePrefixes.length <= axisOrderBounds.mathAxes &&
          (!pending.lanePrefixes.length ||
            describeAxisOrder(
              pending.lanePrefixes.map((lane) =>
                continuationFamily(lane?.prefix)
              )
            ).kind === 'ordered') &&
          Array.from(pending.lanePrefixes).every(
            (lane, i, lanes) =>
              Number.isInteger(lane?.col) &&
              lane.col % 2 === 1 &&
              lane.col > 0 &&
              lane.col < this.colCount &&
              (i === 0 || lane.col > lanes[i - 1].col) &&
              isContinuationPrefixJson(lane.prefix)
          ))) &&
      this.validRootLanePrefixes(pending) &&
      typeof pending.returnCell === 'string' &&
      (pending.returnMathCell === undefined ||
        (this.environmentName === 'alignedat' &&
          this.colCount === 8 &&
          pending.col === 7 &&
          typeof pending.returnMathCell === 'string' &&
          pending.returnMathCell.length <= MAX_LATEX_INPUT_LENGTH)) &&
      ['prefix', 'empty'].includes(pending.phase) &&
      isContinuationPrefixJson(pending.prefix)
    );
  }

  private validStoredOrigin(
    origin: GeneratedContinuation | undefined
  ): origin is GeneratedContinuation {
    if (
      !this.validContinuation(origin) ||
      origin.root ||
      origin.returnCell.length > MAX_LATEX_INPUT_LENGTH
    )
      return false;
    const cell = this.getCell(origin.row, origin.col)!,
      previous = this.getCell(origin.row - 1, origin.returnCol ?? origin.col),
      math = previous
        ? (inlineRowComment(this, previous)?.math ?? previous)
        : undefined;
    return (
      !!previous?.[origin.returnIndex] &&
      (cell.length === 1 ||
        JSON.stringify(cell[1].toJson()) === JSON.stringify(origin.prefix)) &&
      (origin.returnMathCell !== undefined
        ? !!math &&
          origin.returnIndex < math.length &&
          Atom.serialize(math, { defaultMode: 'math' }) ===
            origin.returnMathCell
        : Atom.serialize(previous, { defaultMode: 'math' }) ===
          origin.returnCell)
    );
  }

  static fromJson(json: AtomJson): ArrayAtom {
    const result = new ArrayAtom(
      json.environmentName,
      json.array,
      json.rowGaps,
      {
        ...json,
        preserveRows: true,
      } as any
    );
    // Array construction owns layout options; its native inherited style is a
    // separate Atom property and must survive the same history round-trip.
    result.style = { ...(json.style ?? {}) };
    if (Array.isArray(json.rowLines)) {
      result.rowLines = json.rowLines.filter(
        (i: number) => Number.isInteger(i) && i > 0 && i < result.rowCount
      );
    }
    return result;
  }

  toJson(): AtomJson {
    const result: AtomJson = {
      ...super.toJson(),
      environmentName: this.environmentName,
      array: this._rows.map((row) =>
        row.map((col) => col!.map((x) => x.toJson()))
      ),
      rowGaps: this.rowGaps,
      columns: this.colFormat,
      colSeparationType: this.colSeparationType,
      minColumns: this.minColumns,
      minRows: this.minRows,
      maxRows: this.maxRows,
    };

    if (this.rowLines.length) result.rowLines = [...this.rowLines];
    if (this.continuation)
      result[this.continuation.kind] = structuredClone(this.continuation.value);
    if (this._rowOrigins.size) {
      result.continuationOrigins = [...this._rowOrigins.values()].map(
        (origin) => structuredClone(origin)
      );
    }
    if (this.arraystretch !== undefined)
      result.arraystretch = this.arraystretch;
    if (this.arraycolsep !== undefined) result.arraycolsep = this.arraycolsep;
    if (this.leftDelim) result.leftDelim = this.leftDelim;
    if (this.rightDelim) result.rightDelim = this.rightDelim;
    if (this.isRoot) result.isRoot = true;
    result.minColumns = this.minColumns;
    result.minRows = this.minRows;
    result.maxRows = this.maxRows;
    if (this.mathstyleName) result.mathstyleName = this.mathstyleName;
    if (this.classes.length > 0) result.classes = this.classes;

    return result;
  }

  branch(cell: Branch): readonly Atom[] | undefined {
    if (!isCellBranch(cell)) return undefined;
    return this._rows[cell[0]][cell[1]] ?? undefined;
  }

  createBranch(cell: Branch): Atom[] {
    if (!isCellBranch(cell)) return [];
    this.isDirty = true;
    return (this.branch(cell) as Atom[]) ?? [];
  }

  get rowCount(): number {
    return this._rows.length;
  }

  /** Standard source shape used for independently aligned root propositions. */
  get isRootPropositionStack(): boolean {
    return (
      this.parent?.type === 'root' &&
      this.rowCount > 0 &&
      this.colCount === 1 &&
      !this.operationTarget &&
      rootColumnAlignment(this.environmentName, this.colFormat) !== undefined &&
      !this.leftDelim &&
      !this.rightDelim
    );
  }
  // The empty cell before the first sign is the editable start of "=3, =5".
  get missingFirstOperand(): Atom | undefined {
    if (this.environmentName !== 'alignedat' || this.rowCount < 2)
      return undefined;
    const lhs = this.getCell(0, 0);
    return lhs?.length === 1 &&
      isContinuationPrefixJson(this.getCell(0, 1)?.[1]?.toJson()) &&
      isContinuationPrefixJson(this.getCell(1, 1)?.[1]?.toJson())
      ? lhs[0]
      : undefined;
  }

  get isCenteredPropositionStack(): boolean {
    return (
      this.isRootPropositionStack &&
      rootColumnAlignment(this.environmentName, this.colFormat) === 'c'
    );
  }

  get colCount(): number {
    return this._rows[0].length;
  }

  get maxColumns(): number {
    return this.colFormat.filter((col) => Boolean(col['align'])).length;
  }

  removeBranch(name: Branch): readonly Atom[] {
    this.invalidateContinuation();
    if (isNamedBranch(name)) return super.removeBranch(name);

    const [_first, ...children] = this.branch(name)!;
    // Drop the 'first' element
    console.assert(_first.type === 'first');

    this._rows[name[0]][name[1]] = undefined;
    children.forEach((x) => {
      x.parent = undefined;
      x.parentBranch = undefined;
    });

    this.isDirty = true;
    return children;
  }

  get hasChildren(): boolean {
    return this.children.length > 0;
  }

  get children(): readonly Atom[] {
    const result: Atom[] = [];
    for (const row of this._rows) {
      for (const cell of row) {
        if (cell) {
          for (const atom of cell) {
            result.push(...atom.children);
            result.push(atom);
          }
        }
      }
    }
    return [...result, ...super.children];
  }

  // A logical connector anchors the row. Its operand and relation form
  // one expression, even when Tab has split them into editable cells.
  private joinContinuationCells(
    body: ArrayRow[],
    innerContext: Context,
    nc: number
  ): Set<number> {
    const joined = new Set<number>();
    if (this.environmentName === 'alignedat') {
      for (let col = 3; col < nc; col += 2) {
        const left = col - 2;
        // Explicitly authored columns retain their TeX alignment.
        let generated = false;
        const written = this._rows.some((row, r) => {
          const current = this.continuation?.value;
          const origin = current?.row === r ? current : this._rowOrigins.get(r);
          if (origin?.col !== col || origin.returnAxisCol !== left)
            return false;
          generated = true;
          return (
            isLogicalConnector(row[left]?.[1]?.command) && row[left]!.length > 2
          );
        });
        if (
          !generated ||
          !this._rows.every(
            (row) =>
              row[col - 1]?.length === 1 &&
              (row[left]?.length === 1 ||
                isLogicalConnector(row[left]?.[1]?.command)) &&
              (row[col]?.length === 1 ||
                isContinuationPrefixJson(row[col]?.[1]?.toJson()))
          )
        )
          continue;
        joined.add(col - 1);
        // A new operand still shares the connector cell until Enter or
        // Tab splits it. Its width must not stretch earlier predicates.
        if (
          !written &&
          !this._rows.some(
            (row) => row[left]!.length > 2 && row[col]!.length === 1
          )
        )
          continue;
        joined.add(col);
        let indent = 0;
        for (const [r, row] of body.entries()) {
          const cells = row.cells;
          const operand = this._rows[r][left]!;
          if (operand.length > 1) {
            cells[left].type = 'lift';
            cells[col].type = 'lift';
          } else if (indent) {
            cells[left] = new Box([cells[left], makeColGap(indent)], {
              type: 'ignore',
            });
          }
          cells[left] = new Box(cells.slice(left, col + 1), { type: 'ignore' });
          cells[col - 1] = new Box(null, { type: 'ignore' });
          cells[col] = new Box(null, { type: 'ignore' });
          // A following bare relation continues at the last written relation.
          if (operand.length > 1 && this._rows[r + 1]?.[left]?.length === 1) {
            const measure = Atom.createBox(innerContext, operand, {
              type: 'ignore',
            });
            if (measure) {
              applyInterBoxSpacing(measure, innerContext);
              indent =
                measure.width +
                spacingWidth(measure) +
                innerContext.getRegisterAsEm('thickmuskip');
            }
          }
        }
      }
    }
    return joined;
  }

  // An explicit one-column operation list follows the matrix in the same
  // math branch. Its rows remain ordinary, editable TeX array cells.
  get operationTarget(): ArrayAtom | undefined {
    if (
      this.environmentName !== 'array' ||
      !this.parent ||
      !this.rowCount ||
      this.colCount !== 1 ||
      this.leftSibling?.command !== '\\qquad'
    )
      return undefined;
    const previous = this.leftSibling.leftSibling;
    const target =
      previous?.type === 'leftright' && previous.body?.length === 2
        ? previous.body[1]
        : previous;
    if (
      !(target instanceof ArrayAtom) ||
      target.rowCount !== this.rowCount ||
      !(
        isMatrixEnvironment(target.environmentName) ||
        target.environmentName === 'cases' ||
        (target.environmentName === 'array' && previous.type === 'leftright')
      )
    )
      return undefined;
    return target;
  }

  // A standalone connector and its operand belong to the same expression.
  // Keep the full pair gap if any row uses the column for other content.
  private pairGap(col: number): number {
    let hasOperand = false;
    for (const row of this._rows) {
      const sign = row[col - 1];
      if (!sign || sign.length === 1) continue;
      if (sign.length !== 2 || !isLogicalConnector(sign[1].command))
        return ALIGNEDAT_PAIR_GAP;
      if (row[col]?.[1]) hasOperand = true;
    }
    return hasOperand ? ALIGNEDAT_SIGN_GAP : ALIGNEDAT_PAIR_GAP;
  }

  // The first operand of a leading chain has no sign of its own. Align it
  // with the operand after the first real sign, even when later rows widen.
  private leadingRows(body: ArrayRow[], context: Context): Set<number> {
    const rows = new Set<number>();
    if (!this.isCenteredPropositionStack) return rows;
    for (let r = 1; r < body.length; r++) {
      const current = this.getCell(r, 0)!;
      const previous = this.getCell(r - 1, 0)!;
      if (
        previous.length < 2 ||
        rows.has(r - 1) ||
        previous.slice(1).some((a) => a.mode !== 'math') ||
        isContinuationPrefixJson(previous[1].toJson())
      )
        continue;
      const group = current[1];
      const nested =
        group instanceof ArrayAtom &&
        group.environmentName === 'alignedat' &&
        group.getCell(0, 0)?.length === 1;
      // A connector on a row by itself is a separator between centered
      // propositions. Only a prefix with an operand starts a hanging row.
      if (!nested && current.length < 3) continue;
      const prefix = nested ? group.getCell(0, 1)?.[1] : current[1];
      if (!prefix || !isContinuationPrefixJson(prefix.toJson())) continue;
      const sign = Atom.createBox(context, [prefix], { type: 'ignore' });
      if (!sign) continue;
      applyInterBoxSpacing(sign, context);
      // A sign in its own cell is followed by the inter-pair gap.
      const offset =
        (nested ? ALIGNEDAT_SIGN_GAP : 0) +
        sign.width +
        spacingWidth(sign) +
        (nested && group.getCell(0, 1)?.length === 2 && group.getCell(0, 2)?.[1]
          ? group.pairGap(2)
          : context.getRegisterAsEm('thickmuskip'));
      body[r - 1].cells[0].left = offset;
      rows.add(r - 1);
      rows.add(r);
    }
    return rows;
  }

  private renderRows(innerContext: Context) {
    const operationTarget = this.operationTarget;
    const arraystretch =
      operationTarget?.arraystretch ??
      this.arraystretch ??
      innerContext.getRegisterAsNumber('arraystretch') ??
      1.0;
    const arrayskip = arraystretch * BASELINE_SKIP;
    const arstrutHeight = 0.7 * arrayskip;
    const arstrutDepth = 0.3 * arrayskip; // \@arstrutbox in lttab.dtx
    let totalHeight = 0;
    const lanes = systemLaneLayout(this, innerContext);
    const body: ArrayRow[] = [];
    let nc = 0;
    const nr = this._rows.length;
    for (let r = 0; r < nr; ++r) {
      const inrow = this._rows[r];
      nc = Math.max(nc, inrow.length);
      // The "inner" is in mathstyleName. Create a **new** context for the
      // cells, with the same mathstyleName, but this will prevent the
      // style correction from being applied twice
      const cellContext = new Context(
        { parent: innerContext, mathstyle: this.mathstyleName },
        this.style
      );
      let height = arstrutHeight / cellContext.scalingFactor; // \@array adds an \@arstrut
      let depth = arstrutDepth / cellContext.scalingFactor; // To each row (via the template)
      const outrow: ArrayRow = { cells: [], height: 0, depth: 0, pos: 0 };
      for (const element of inrow) {
        const inlineComment = element
          ? inlineRowComment(this, element)
          : undefined;
        const mathElement = inlineComment?.math ?? element;
        const rootAnchor =
          ((this.generatedContinuation?.root &&
            r === this.generatedContinuation.row) ||
            this.isCenteredPropositionStack) &&
          element === inrow[0] &&
          mathElement &&
          isEmptyCell(mathElement);
        const mathBox = rootAnchor
          ? new Box(
              [
                makeEmptyLineAnchor(mathElement!, cellContext, {
                  height: arstrutHeight / cellContext.scalingFactor,
                  depth: arstrutDepth / cellContext.scalingFactor,
                }),
              ],
              { type: 'ignore', classes: 'ML__continuation-root' }
            )
          : this.isMultiline && mathElement && isEmptyMultilineCell(mathElement)
            ? makeEmptyLineAnchor(mathElement!, cellContext, {
                height: arstrutHeight / cellContext.scalingFactor,
                depth: arstrutDepth / cellContext.scalingFactor,
              })
            : ((!inlineComment && element ? lanes?.get(element) : undefined) ??
              Atom.createBox(cellContext, mathElement, { type: 'ignore' }) ??
              new Box(null, { type: 'ignore' }));
        // The first row is indented using TeX metrics. Reserve the same
        // advance for each leading sign even before the math fonts load.
        if (
          this.isCenteredPropositionStack ||
          (this.environmentName === 'alignedat' &&
            this.parent instanceof ArrayAtom &&
            this.parent.isCenteredPropositionStack &&
            element === inrow[1] &&
            inrow[0]?.length === 1)
        ) {
          const prefix = mathElement?.[1];
          if (
            prefix?.id &&
            (prefix.type === 'mrel' || prefix.type === 'macro') &&
            isContinuationPrefixJson(prefix.toJson())
          )
            reservePrefixWidth(mathBox, prefix.id);
        }
        let elt = mathBox;
        if (inlineComment) {
          const comment =
            Atom.createBox(cellContext, inlineComment.comment, {
              type: 'ignore',
            }) ?? new Box(null, { type: 'ignore' });
          comment.classes += ' ML__root-comment-zone ML__root-comments';
          comment.width = 0;
          comment.setStyle('display', 'inline-block');
          comment.setStyle('position', 'absolute');
          comment.setStyle('left', '100%');
          elt = new Box([mathBox, comment], {
            type: 'ignore',
            classes: 'ML__root-comment-row',
          });
        }
        depth = Math.max(depth, elt.depth);
        height = Math.max(height, elt.height);
        outrow.cells.push(elt);
      }

      let gap: number = convertDimensionToEm(this.rowGaps[r]) ?? 0;
      if (gap > 0) {
        // \@argarraycr
        gap += arstrutDepth;
        depth = Math.max(depth, gap); // \@xargarraycr

        gap = 0;
      }

      // If not last row, add 'jot' of depth
      // This does not apply to matrix environments, and cases.
      // It *does* appear to apply to `dcases` and `rcases` environments
      if (
        r < nr - 1 &&
        !isMatrixEnvironment(this.environmentName) &&
        this.environmentName !== 'cases' &&
        this.environmentName !== 'array'
      )
        depth += innerContext.getRegisterAsEm('jot');

      outrow.height = height;
      outrow.depth = depth;
      totalHeight += height;
      outrow.pos = totalHeight;
      totalHeight += depth + gap; // \@yargarraycr
      body.push(outrow);
    }

    return { body, nc, totalHeight };
  }

  render(context: Context): Box | null {
    // See http://tug.ctan.org/macros/latex/base/ltfsstrc.dtx
    // and http://tug.ctan.org/macros/latex/base/lttab.dtx

    const innerContext = new Context(
      { parent: context, mathstyle: this.mathstyleName },
      this.style
    );

    const arrayRuleWidth = innerContext.getRegisterAsEm('arrayrulewidth');
    const arrayColSep = innerContext.getRegisterAsEm('arraycolsep');
    const doubleRuleSep = innerContext.getRegisterAsEm('doublerulesep');

    // Row spacing
    const operationTarget = this.operationTarget;
    let arraycolsep =
      typeof this.arraycolsep === 'number' ? this.arraycolsep : arrayColSep;
    // A one-column operation block already has a separator on its left.
    if (operationTarget) arraycolsep = 0;
    else if (this.colSeparationType === 'small') {
      // We're in a {smallmatrix}. Default column space is \thickspace,
      // i.e. 5/18em = 0.2778em, per amsmath.dtx for {smallmatrix}.
      // But that needs adjustment because LaTeX applies \scriptstyle to the
      // entire array, including the colspace, but this function applies
      // \scriptstyle only inside each element.
      const localMultiplier = new Context({
        parent: context,
        mathstyle: 'scriptstyle',
      }).scalingFactor;
      arraycolsep = 0.2778 * (localMultiplier / context.scalingFactor);
    }
    // Lay out both halves before sizing the delimiters. Reuse the operation
    // cells when the following sibling renders so each atom binds only once.
    const rows =
      context.operationRows.get(this) ?? this.renderRows(innerContext);
    const { body, nc } = rows;
    let { totalHeight } = rows;
    const owner =
      this.parent?.type === 'leftright' && this.parent.body?.length === 2
        ? this.parent
        : this;
    const operations = owner.parent && owner.rightSibling?.rightSibling;
    if (
      operations instanceof ArrayAtom &&
      operations.operationTarget === this
    ) {
      const notes = operations.renderRows(
        new Context(
          { parent: context, mathstyle: operations.mathstyleName },
          operations.style
        )
      );
      totalHeight = 0;
      let previousBottom = 0;
      let crowded = false;
      for (const [i, row] of body.entries()) {
        const note = notes.body[i];
        if (i > 0) {
          const gap = row.pos - row.height - previousBottom;
          totalHeight +=
            crowded || note.height > row.height
              ? Math.max(gap, innerContext.getRegisterAsEm('jot'))
              : gap;
        }
        previousBottom = row.pos + row.depth;
        crowded = note.depth > row.depth;
        row.height = note.height = Math.max(row.height, note.height);
        row.depth = note.depth = Math.max(row.depth, note.depth);
        row.pos = note.pos = totalHeight + row.height;
        totalHeight = row.pos + row.depth;
      }
      notes.totalHeight = totalHeight;
      context.operationRows.set(operations, notes);
    }

    // For inline array environments, align the first row's baseline rather than
    // centering around the math axis to avoid blank space above (see issue #2512)
    const inlineArray =
      this.environmentName === 'array' &&
      this.parent?.type !== 'leftright' &&
      !operationTarget;
    const offset = inlineArray
      ? body[0].height // Align to first row's baseline
      : totalHeight / 2 + AXIS_HEIGHT; // Center around math axis
    // A native root caret belongs at the left of the first column, even when
    // authored LHS cells are right-aligned. Fill only its empty layout box;
    // the actual native cell remains a single sentinel, with no phantom math.
    if (this.generatedContinuation?.root && !this.isCenteredPropositionStack) {
      const anchor = body[this.generatedContinuation.row]?.cells[0];
      if (anchor) {
        const width = Math.max(
          0,
          ...body.map((row) => row.cells[0]?.width ?? 0)
        );
        anchor.width = width;
        anchor.setStyle('width', width, 'em');
        anchor.setStyle('display', 'inline-block');
      }
    }
    const commentPadding = rootCommentPadding(this, innerContext);
    if (commentPadding !== undefined && commentPadding > 0) {
      for (const row of body) {
        const spacer = row.cells[nc - 2];
        if (spacer) {
          spacer.width += commentPadding;
          spacer.setStyle('width', spacer.width, 'em');
          spacer.setStyle('display', 'inline-block');
        }
      }
    }
    const joined = this.joinContinuationCells(body, innerContext, nc);
    const leading = this.leadingRows(body, innerContext);
    const contentCols: Box[] = [];
    for (let colIndex = 0; colIndex < nc; colIndex++) {
      const stack: VBoxElementAndShift[] = [];
      for (const [r, row] of body.entries()) {
        const element = row.cells[colIndex];
        if (element) {
          element.depth = row.depth;
          element.height = row.height;

          stack.push({
            box: element,
            shift: row.pos - offset,
            classes: leading.has(r) ? ['ML__leading-row'] : undefined,
          });
        }
      }

      if (stack.length > 0)
        contentCols.push(new VBox({ individualShift: stack }));
    }

    // Iterate over each column description.
    // Each `colDesc` will indicate whether to insert a gap, a rule or
    // a column from 'contentCols'
    const cols: Box[] = [];
    let previousColContent = false;
    let previousColRule = false;
    let currentContentCol = 0;
    let firstColumn = !this.leftDelim;
    const { colFormat } = this;
    for (const colDesc of colFormat) {
      if ('align' in colDesc && currentContentCol >= contentCols.length) {
        // If there are more column format than content, we're done
        break;
      }
      if ('align' in colDesc) {
        // If an alignment is specified, insert a column of content
        if (previousColContent && !joined.has(currentContentCol)) {
          // If no gap was provided, insert a default gap between
          // consecutive columns of content
          cols.push(makeColGap(2 * arraycolsep));
        } else if (previousColRule || firstColumn) {
          // If the previous column was a rule or this is the first column
          // add a smaller gap
          cols.push(makeColGap(arraycolsep));
        }

        cols.push(
          new Box(contentCols[currentContentCol], {
            classes: 'col-align-' + colDesc.align,
          })
        );
        currentContentCol++;
        previousColContent = true;
        previousColRule = false;
        firstColumn = false;
      } else if ('gap' in colDesc) {
        //
        // Something to insert in between columns of content
        //
        if (typeof colDesc.gap === 'number') {
          // It's a number, indicating how much space, in em,
          // to leave in between columns
          if (!joined.has(currentContentCol)) {
            const gap =
              this.environmentName === 'alignedat' &&
              colDesc.gap === ALIGNEDAT_PAIR_GAP
                ? this.pairGap(currentContentCol)
                : colDesc.gap;
            cols.push(makeColGap(gap));
          }
        } else {
          // It's a list of atoms.
          // Create a column made up of the mathlist
          // as many times as there are rows.
          const col = makeColOfRepeatingElements(
            context,
            body,
            offset,
            colDesc.gap
          );
          if (col) cols.push(col);
        }

        previousColContent = false;
        previousColRule = false;
        firstColumn = false;
      } else if ('separator' in colDesc) {
        //
        // It's a column separator.
        //

        const separator = new Box(null, { classes: 'ML__vertical-separator' });
        // The rule straddles the baseline just like the adjacent columns.
        separator.height = offset;
        separator.depth = totalHeight - offset;
        separator.setStyle('height', totalHeight, 'em');
        separator.setStyle(
          'border-right',
          `${arrayRuleWidth}em ${colDesc.separator} currentColor`
        );
        // We have box-sizing border-box, no need to correct the margin
        // separator.setStyle(
        //   'margin',
        //   `0 -${context.metrics.arrayRuleWidth / 2}em`
        // );
        separator.setStyle('vertical-align', -(totalHeight - offset), 'em');
        let gap = 0;
        if (previousColRule) gap = doubleRuleSep - arrayRuleWidth;
        else if (previousColContent) gap = arraycolsep - arrayRuleWidth;

        separator.left = gap;
        cols.push(separator);
        previousColContent = false;
        previousColRule = true;
        firstColumn = false;
      }
    }

    if (previousColContent && !this.rightDelim) {
      // If the last column was content, add a small gap
      cols.push(makeColGap(arraycolsep));
    }

    const inner = new Box(cols, {
      classes: ['ML__mtable', ...this.classes].join(' '),
    });
    if (
      commentPadding !== undefined ||
      this.rows.some((row) =>
        row.some((cell) => cell && inlineRowComment(this, cell))
      )
    )
      inner.classes += ' ML__root-comments';

    if (this.rowLines.length) {
      inner.setStyle('position', 'relative');
      inner.setStyle('display', 'inline-block');
      for (const index of this.rowLines) {
        const row = body[index];
        if (!row) continue;
        const rule = new Box(null, { classes: 'ML__horizontal-separator' });
        rule.setStyle('position', 'absolute');
        rule.setStyle('left', '0');
        rule.setStyle('width', '100%');
        rule.setStyle('top', row.pos - row.height, 'em');
        rule.setStyle('border-top', `${arrayRuleWidth}em solid currentColor`);
        inner.children!.push(rule);
      }
    }

    // For inline array environments, adjust the box height/depth to align
    // properly with surrounding text (see issue #2512)
    if (inlineArray) {
      inner.height = body[0].height;
      inner.depth = totalHeight - body[0].height;
    }

    if (
      (!this.leftDelim || this.leftDelim === '.') &&
      (!this.rightDelim || this.rightDelim === '.')
    ) {
      // There are no delimiters around the array, just return what
      // we've built so far.
      if (this.caret) inner.caret = this.caret;
      return this.bind(context, inner);
    }

    // There is at least one delimiter. Wrap the inner of the array with
    // appropriate left and right delimiters
    const innerHeight = inner.height;
    const innerDepth = inner.depth;
    const base = this.bind(
      context,
      new Box(
        [
          this.bind(
            context,
            makeLeftRightDelim(
              'open',
              this.leftDelim ?? '.',
              innerHeight,
              innerDepth,
              innerContext,
              { isSelected: this.isSelected }
            )
          ),
          inner,
          this.bind(
            context,
            makeLeftRightDelim(
              'close',
              this.rightDelim ?? '.',
              innerHeight,
              innerDepth,
              innerContext,
              { isSelected: this.isSelected }
            )
          ),
        ],
        { type: 'ord' }
      )
    );
    if (!base) return null;

    base.setStyle('display', 'inline-block');
    if (this.caret) base.caret = this.caret;

    return this.bind(context, this.attachSupsub(context, { base: base }));
  }

  _serialize(options: ToLatexOptions): string {
    const result: string[] = [];

    // Only wrap in \displaylines{} if there are multiple rows
    if (this.environmentName === 'lines' && this._rows.length > 1)
      result.push(`\\displaylines{`);
    else if (this.environmentName !== 'lines')
      result.push(`\\begin{${this.environmentName}}`);

    if (this.environmentName === 'alignedat')
      result.push(`{${this.minColumns / 2}}`);

    if (this.environmentName === 'array') {
      result.push('{');
      if (this.colFormat !== undefined) {
        for (const format of this.colFormat) {
          if ('align' in format && typeof format.align === 'string')
            result.push(format.align);
          else if ('separator' in format && format.separator === 'solid')
            result.push('|');
          else if ('separator' in format && format.separator === 'dashed')
            result.push(':');
        }
      }

      result.push('}');
    }

    for (let row = 0; row < this._rows.length; row++) {
      if (this.rowLines.includes(row)) result.push('\\hline ');
      for (let col = 0; col < this._rows[row].length; col++) {
        if (col > 0) result.push(' & ');
        result.push(Atom.serialize(this._rows[row][col], options));
      }

      // Adds a separator between rows (but not after the last row)
      if (row < this._rows.length - 1) {
        const gap = this.rowGaps[row];
        if (gap?.dimension)
          result.push(`\\\\[${gap.dimension} ${gap.unit ?? 'pt'}] `);
        else result.push('\\\\ ');
      }
    }

    // TeX ignores one trailing empty row in non-multiline environments.
    // Emit its terminating row separator so an actual authored empty cell/row
    // survives a fresh parse, without synthetic math or placeholder tokens.
    const lastRow = this._rows[this._rows.length - 1];
    if (!this.isMultiline && lastRow?.length === 1 && isEmptyCell(lastRow[0]!))
      result.push('\\\\ ');

    // Only close \displaylines{} if there are multiple rows
    if (this.environmentName === 'lines' && this._rows.length > 1)
      result.push(`}`);
    else if (this.environmentName !== 'lines')
      result.push(`\\end{${this.environmentName}}`);

    return joinLatex(result);
  }

  forEachCell(
    callback: (cell: readonly Atom[], row: number, col: number) => void
  ): void {
    for (let i = 0; i < this.rowCount; i++)
      for (let j = 0; j < this.colCount; j++) callback(this._rows[i][j]!, i, j);
  }

  getCell(row: number, col: number): readonly Atom[] | undefined {
    return this._rows[row]?.[col];
  }

  setCell(row: number, column: number, value: readonly Atom[]): void {
    const origin = this.continuation?.value;
    if (
      !origin?.rootLanePrefixes?.length ||
      origin.row !== row ||
      origin.col !== column
    )
      this.invalidateContinuation(false);
    this._rowOrigins.delete(row);
    this._rowOrigins.delete(row + 1);
    console.assert(
      this.type === 'array' &&
        Array.isArray(this._rows) &&
        this._rows[row][column] !== undefined
    );
    for (const atom of this._rows[row][column]!) {
      atom.parent = undefined;
      atom.parentBranch = undefined;
    }

    const atoms = [
      new Atom({ type: 'first', mode: this.mode }),
      ...value.filter((x) => x.type !== 'first'),
    ];

    this._rows[row][column] = atoms;

    adjustBranches(this);

    this.isDirty = true;
  }

  addRowBefore(row: number): void {
    this.invalidateContinuation(false);
    this.rebaseRowOrigins(row, false);
    // A gap after row i belongs to the same boundary as rule i + 1.
    const gap = Math.max(0, row - 1);
    if (gap < this.rowGaps.length) {
      this.rowGaps = [
        ...this.rowGaps.slice(0, gap),
        { dimension: 0 },
        ...this.rowGaps.slice(gap),
      ];
    }
    this.rowLines = this.rowLines.map((i) => (i >= row ? i + 1 : i));
    console.assert(this.type === 'array' && Array.isArray(this._rows));

    this._rows.splice(
      row,
      0,
      Array.from({ length: this.colCount }, () =>
        makeEmptyCell(
          this,
          !this.isMultiline && this.environmentName !== 'alignedat'
        )
      )
    );
    adjustBranches(this);
    this.isDirty = true;
  }

  addRowAfter(row: number): void {
    this.addRowBefore(row + 1);
  }

  removeRow(row: number): void {
    this.invalidateContinuation(false);
    this.rebaseRowOrigins(row, true);
    const gap = Math.max(0, row - 1);
    if (gap < this.rowGaps.length) {
      this.rowGaps = [
        ...this.rowGaps.slice(0, gap),
        ...this.rowGaps.slice(gap + 1),
      ];
    }
    this.rowLines = this.rowLines
      .filter((i) => i !== row && !(row === 0 && i === 1))
      .map((i) => (i > row ? i - 1 : i));
    console.assert(
      this.type === 'array' && Array.isArray(this._rows) && this.rowCount > row
    );

    const deleted = this._rows.splice(row, 1);
    for (const column of deleted) {
      for (const cell of column) {
        if (cell) {
          for (const child of cell) {
            child.parent = undefined;
            child.parentBranch = undefined;
          }
        }
      }
    }

    adjustBranches(this);
    this.isDirty = true;
  }

  addColumnBefore(col: number): void {
    this.invalidateContinuation();
    console.assert(this.type === 'array' && Array.isArray(this._rows));
    for (const row of this._rows) row.splice(col, 0, makeEmptyCell(this));

    adjustBranches(this);
    this.isDirty = true;
  }

  addColumnAfter(col: number): void {
    this.invalidateContinuation();
    console.assert(this.type === 'array' && Array.isArray(this._rows));
    for (const row of this._rows) row.splice(col + 1, 0, makeEmptyCell(this));

    adjustBranches(this);
    this.isDirty = true;
  }

  addColumn(): void {
    this.addColumnAfter(this.colCount - 1);
  }

  removeColumn(col: number): void {
    this.invalidateContinuation();
    console.assert(
      this.type === 'array' && Array.isArray(this._rows) && this.colCount > col
    );
    for (const row of this._rows) {
      const deleted = row.splice(col, 1);
      for (const cell of deleted) {
        if (cell) {
          for (const child of cell) {
            child.parent = undefined;
            child.parentBranch = undefined;
          }
        }
      }
    }
    adjustBranches(this);
    this.isDirty = true;
  }

  /** Explicit alignedat pair mutation; ordinary single-column operations stay separate. */
  insertColumnPair(pair: number): boolean {
    if (
      this.environmentName !== 'alignedat' ||
      this.colCount >= 8 ||
      !Number.isInteger(pair) ||
      pair < 0 ||
      pair > this.colCount / 2
    )
      return false;
    for (const row of this._rows)
      row.splice(2 * pair, 0, makeEmptyCell(this), makeEmptyCell(this));
    this.updateAlignedatColumns();
    return true;
  }

  removeColumnPair(pair: number): boolean {
    if (
      this.environmentName !== 'alignedat' ||
      this.colCount <= 2 ||
      !Number.isInteger(pair) ||
      pair < 0 ||
      pair >= this.colCount / 2
    )
      return false;
    for (const row of this._rows) {
      for (const cell of row.splice(2 * pair, 2)) {
        for (const atom of cell ?? []) {
          atom.parent = undefined;
          atom.parentBranch = undefined;
        }
      }
    }
    this.updateAlignedatColumns();
    return true;
  }

  private updateAlignedatColumns(): void {
    this.invalidateContinuation();
    this.minColumns = this._rows[0].length;
    this.colFormat = alignedatColumns(this.minColumns / 2);
    adjustBranches(this);
    this.isDirty = true;
  }

  get cells(): (readonly Atom[])[] {
    const result: (readonly Atom[])[] = [];
    for (const row of this._rows) {
      for (const cell of row)
        if (cell) result.push(cell.filter((x) => x.type !== 'first'));
    }
    return result;
  }

  get rows(): (undefined | readonly Atom[])[][] {
    return this._rows!;
  }
}

function reservePrefixWidth(box: Box, id: string): boolean {
  if (box.id !== id) {
    return (
      box.children?.some((child) => reservePrefixWidth(child, id)) ?? false
    );
  }
  const width = (box.width + spacingWidth(box)) / box.scale;
  if (width > 0) {
    box.setStyle('display', 'inline-block');
    box.setStyle('width', width, 'em');
  }
  return true;
}

const ALIGNEDAT_PAIR_GAP = 1;
const ALIGNEDAT_SIGN_GAP = 0.25;

export function alignedatColumns(pairs: number): ColumnFormat[] {
  const columns: ColumnFormat[] = [{ gap: 0 }];
  for (let i = 0; i < pairs; i++) {
    if (i > 0) columns.push({ gap: ALIGNEDAT_PAIR_GAP });
    columns.push({ align: 'r' }, { gap: ALIGNEDAT_SIGN_GAP }, { align: 'l' });
  }
  columns.push({ gap: 0 });
  return columns;
}

/** Create an empty cell. */
function makeEmptyCell(
  parent: ArrayAtom,
  withPlaceholder = false
): readonly Atom[] {
  const first = new Atom({ type: 'first', mode: parent.mode });
  first.parent = parent;
  const result = [first];
  if (withPlaceholder) {
    const placeholder = new PlaceholderAtom();
    placeholder.parent = parent;
    result.push(placeholder);
  }
  return result;
}

function adjustBranches(array: ArrayAtom): void {
  for (let i = 0; i < array.rowCount; i++) {
    for (let j = 0; j < array.colCount; j++) {
      const atoms = array.getCell(i, j);
      if (atoms) {
        for (const atom of atoms) {
          if (atom) {
            atom.parent = array;
            atom.parentBranch = [i, j];
          }
        }
      }
    }
  }
}

/**
 * Create a column separator box.
 */
function makeColGap(width: number): Box {
  const result = new Box(null, { classes: 'ML__arraycolsep' });
  result.width = width;
  return result;
}

/**
 * Create a column of repeating elements.
 */
function makeColOfRepeatingElements(
  context: Context,
  rows: ArrayRow[],
  offset: number,
  element: readonly Atom[] | undefined
): Box | null {
  if (!element) return null;
  const col: VBoxElementAndShift[] = [];
  for (const row of rows) {
    const cell = Atom.createBox(context, element, { type: 'ignore' });
    if (cell) {
      cell.depth = row.depth;
      cell.height = row.height;
      col.push({ box: cell, shift: row.pos - offset });
    }
  }

  return new VBox({ individualShift: col }).wrap(context);
}
