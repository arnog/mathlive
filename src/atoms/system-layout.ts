import { isLogicalConnector } from '../common/continuation-roles';
import { Atom } from '../core/atom-class';
import type { Context } from '../core/context';
import { Box } from '../core/box';
import type { LeftRightAtom } from './leftright';
import type { ArrayAtom } from './array';

// Explicit braced arrays declare their own lanes across compatible systems.
function eligible(a: Atom): a is ArrayAtom {
  const x = a as ArrayAtom;
  return (
    x.type === 'array' &&
    x.environmentName === 'array' &&
    x.colCount >= 3 &&
    x.colCount <= 8 &&
    x.rowCount <= 16 &&
    x.parent?.type === 'leftright' &&
    ['\\{', '\\lbrace', '{'].includes(
      (x.parent as LeftRightAtom).leftDelim ?? ''
    ) &&
    x.colFormat.every((c) => 'align' in c) &&
    x.rows.every((r) =>
      r[x.colCount - 2]
        ?.filter((a) => a.type !== 'first')
        .every((a) => a.type === 'mrel' && a.value === '=')
    )
  );
}
function variable(cell: readonly Atom[]): number {
  let i = cell.length - 1;
  if (cell[i]?.type === 'subsup' && cell[i].hasEmptyBranch('superscript')) i--;
  const a = cell[i];
  if (!a || a.type === 'first') return -1;
  if (
    a.type !== 'mord' ||
    !/^[a-zA-Z]$/.test(a.value ?? '') ||
    !a.hasEmptyBranch('superscript') ||
    Object.keys(a.style).length > 0
  )
    return -1;
  // Coefficients/signs only: no relations, products of scripted powers, groups,
  // fractions or opaque macros whose variable ownership would be ambiguous.
  if (
    cell
      .slice(0, i)
      .some(
        (a) =>
          a.type !== 'first' &&
          !(
            (a.type === 'mord' &&
              /^[a-zA-Z0-9]$/.test(a.value ?? '') &&
              a.hasEmptyBranch('superscript')) ||
            (a.type === 'mbin' && /^[+-−]$/.test(a.value ?? '')) ||
            (a.type === 'subsup' &&
              a.hasEmptyBranch('superscript') &&
              a.subscript?.every(
                (x) => x.type === 'first' || /^[0-9]$/.test(x.value ?? '')
              ))
          )
      )
  )
    return -1;
  return i;
}

// Each array render creates a fresh inner context. Share a successful layout
// only with the other systems measured by that pass, never across redraws.
type MeasuredSystems = Map<ArrayAtom, Map<Cell, Box>>;
const pendingLayouts = new WeakMap<Context, MeasuredSystems>();

/** Ephemeral native Box layout, never a source/tree transformation. */
export function systemLaneLayout(
  target: ArrayAtom,
  context: Context
): Map<readonly Atom[], Box> | undefined {
  if (!context.alignSystemColumns) return undefined;
  if (
    target.isCenteredPropositionStack ||
    target.environmentName === 'alignedat'
  )
    pendingLayouts.set(context, new Map());
  const explicit = eligible(target);
  let siblings: MeasuredSystems | undefined;
  if (target.environmentName === 'cases' || explicit) {
    for (let parent = context.parent; parent; parent = parent.parent) {
      const pending = pendingLayouts.get(parent);
      if (!pending) continue;
      const measured = pending.get(target);
      if (measured) {
        pending.delete(target);
        return measured;
      }
      siblings ??= pending;
    }
  }
  if (!explicit) return naturalLayout(target, context, siblings);
  let owner: Atom = target;
  for (let p = target.parent; p; p = p.parent) {
    if (
      p.type === 'array' &&
      (p as ArrayAtom).environmentName === 'alignedat'
    ) {
      owner = p;
      break;
    }
  }
  const lane = target.parent?.parentBranch;
  if (
    owner !== target &&
    (target.parent?.parent !== owner || !Array.isArray(lane))
  )
    return undefined;
  // Share only a contiguous run in the same column. A separate statement
  // between two systems starts a new scope even if the variable names agree.
  const scopes = [target];
  if (owner !== target && Array.isArray(lane)) {
    const rows = (owner as ArrayAtom).rows;
    const at = (r: number) => {
      const cell = rows[r]?.[lane[1]];
      if (!cell) return undefined;
      const fence = cell[cell.length - 1];
      const inner = fence?.body?.[1];
      return inner &&
        eligible(inner) &&
        fence?.body?.length === 2 &&
        (cell.length === 2 ||
          (cell.length === 3 && isLogicalConnector(cell[1].command))) &&
        inner.colCount === target.colCount &&
        JSON.stringify(inner.colFormat) === JSON.stringify(target.colFormat)
        ? inner
        : undefined;
    };
    if (at(lane[0]) === target) {
      for (const delta of [-1, 1]) {
        for (let r = lane[0] + delta; scopes.length <= 16; r += delta) {
          const next = at(r);
          if (!next) break;
          scopes.push(next);
        }
      }
    }
  }
  if (
    scopes.length > 16 ||
    scopes.some(
      (s) =>
        s.rowCount !== target.rowCount ||
        s.mathstyleName !== target.mathstyleName ||
        JSON.stringify(s.style) !== JSON.stringify(target.style)
    )
  )
    return undefined;
  const keys = new Map<number, string>();
  const entries: {
    cell: readonly Atom[];
    prefix: Box;
    suffix: Box;
    col: number;
  }[] = [];
  const prefixWidths: number[] = [],
    suffixWidths: number[] = [];
  for (const scope of scopes) {
    for (const row of scope.rows) {
      for (let col = 0; col < scope.colCount - 2; col++) {
        const cell = row[col]!;
        const content = cell.filter((a) => a.type !== 'first');
        const i = variable(cell);
        if (
          content.length &&
          i < 0 &&
          !content.every(
            (a) => a.type === 'mbin' && /^[+-−]$/.test(a.value ?? '')
          )
        )
          return undefined;
        if (i >= 0) {
          const key = Atom.serialize(cell.slice(i), { defaultMode: 'math' });
          if (keys.has(col) && keys.get(col) !== key) return undefined;
          keys.set(col, key);
        }
        const prefix =
          Atom.createBox(context, i >= 0 ? cell.slice(0, i) : cell, {
            type: 'ignore',
          }) ?? new Box(null);
        const suffix =
          Atom.createBox(context, i >= 0 ? cell.slice(i) : [], {
            type: 'ignore',
          }) ?? new Box(null);
        prefixWidths[col] = Math.max(prefixWidths[col] ?? 0, prefix.width);
        suffixWidths[col] = Math.max(suffixWidths[col] ?? 0, suffix.width);
        entries.push({ cell, prefix, suffix, col });
      }
    }
  }
  // A variable may not occupy two distinct ordered lanes. Incompatible order
  // falls back to native authored array alignment rather than reordering math.
  if (new Set(keys.values()).size !== keys.size) return undefined;
  const result = new Map<readonly Atom[], Box>();
  for (const { cell, prefix, suffix, col } of entries) {
    fit(prefix, prefixWidths[col], true);
    fit(suffix, suffixWidths[col], false);
    result.set(
      cell,
      new Box([prefix, suffix], { type: 'ignore', classes: 'ML__system-lane' })
    );
  }
  for (const scope of scopes)
    if (scope !== target) siblings?.set(scope, result);
  return result;
}

// Match the coefficient's right edge to the variable's left edge. Empty boxes
// reserve a missing term's width without adding any atoms or caret positions.
function fit(box: Box, width: number, right: boolean): void {
  box.width = Math.ceil(width * 100) / 100;
  box.setStyle('display', 'inline-block');
  box.classes += right ? ' ML__system-coefficient' : ' ML__system-variable';
}

type Cell = readonly Atom[];
const digit = (a: Atom) => a.type === 'mord' && /^[0-9]$/.test(a.value ?? '');
const sign = (a: Atom) => a.type === 'mbin' && /^[+−-]$/.test(a.value ?? '');

function decimal(cell: Cell): number | undefined {
  const start = sign(cell[1]) ? 2 : 1;
  let i = start;
  while (cell[i] && digit(cell[i])) i++;
  if (i === start) return undefined;
  if (i === cell.length) return i;
  if (
    cell[i].type === 'mord' &&
    cell[i].value === '.' &&
    i + 1 < cell.length &&
    cell.slice(i + 1).every(digit)
  )
    return i;
  return undefined;
}

// One linear term is an optional sign, optional integer coefficient and
// one plain variable. Products, powers and repeated variables are ambiguous.
function equation(cell: Cell, next?: Cell) {
  const split = next && next.length > 1;
  const eq = split ? 1 : cell.findIndex((a) => a.type === 'mrel');
  const rhs = split ? next : cell;
  if (
    eq < 1 ||
    rhs[eq].type !== 'mrel' ||
    rhs[eq].value !== '=' ||
    eq + 1 >= rhs.length ||
    // The result is one native subtree sequence. It contributes no variable
    // columns, even when it contains fractions, signs, powers or radicals.
    rhs
      .slice(eq + 1)
      .some(
        (a) =>
          a.mode !== 'math' ||
          ['mrel', 'array', 'error', 'latexgroup', 'composition'].includes(
            a.type ?? ''
          )
      ) ||
    !plain(cell.slice(0, split ? cell.length : eq))
  )
    return undefined;
  const terms = new Map<string, number>();
  const end = split ? cell.length : eq;
  let i = 1;
  while (i < end) {
    if (sign(cell[i])) i++;
    else if (i > 1) return undefined;
    while (i < end && digit(cell[i])) i++;
    const key = cell[i]?.value;
    if (
      i >= end ||
      cell[i].type !== 'mord' ||
      !key ||
      !/^[a-zA-Z]$/.test(key) ||
      terms.has(key)
    )
      return undefined;
    terms.set(key, i++);
  }
  return terms.size
    ? { cell, terms, split, end, result: rhs.slice(eq + 1) }
    : undefined;
}
type Equation = NonNullable<ReturnType<typeof equation>>;

// Couple adjacent systems in one proposition column only. A different
// environment, intervening expression or style change ends the group.
function adjacentSystems(array: ArrayAtom): ArrayAtom[] {
  const parent = array.parent as ArrayAtom | undefined;
  const branch = array.parentBranch;
  if (
    array.environmentName !== 'cases' ||
    !Array.isArray(branch) ||
    parent?.type !== 'array' ||
    !(
      parent.isCenteredPropositionStack ||
      parent.environmentName === 'alignedat'
    )
  )
    return [array];
  // A standalone initial system and the following leading-operator
  // group form the same chain, despite living in two native arrays.
  const [row, col] = branch;
  const outer = parent.parent as ArrayAtom | undefined;
  const location = parent.parentBranch;
  const group = parent.isCenteredPropositionStack
    ? (parent.getCell(row + 1, 0)?.[1] as ArrayAtom | undefined)
    : parent;
  if (
    group?.type === 'array' &&
    group.environmentName === 'alignedat' &&
    group.getCell(0, 0)?.length === 1 &&
    group.rowCount < 16 &&
    group.rows.every((r) => r[0]?.length === 1)
  ) {
    const first = parent.isCenteredPropositionStack
      ? array
      : outer?.type === 'array' &&
          outer.isCenteredPropositionStack &&
          Array.isArray(location)
        ? (outer.getCell(location[0] - 1, 0)?.[1] as ArrayAtom | undefined)
        : undefined;
    if (first?.environmentName === 'cases') {
      const chain = [first];
      for (const row of group.rows) {
        const c = row[1];
        if (!c || !isLogicalConnector(c[1]?.command)) break;
        if (c.length === 2) break;
        if (c.length !== 3 || (c[2] as ArrayAtom).environmentName !== 'cases')
          break;
        chain.push(c[2] as ArrayAtom);
      }
      if (chain.length > 1 && chain.includes(array) && chain.every(compatible))
        return chain;
    }
  }
  function compatible(candidate: ArrayAtom): boolean {
    return (
      candidate.type === 'array' &&
      candidate.environmentName === 'cases' &&
      candidate.colCount === 1 &&
      candidate.rowCount >= 2 &&
      candidate.rowCount <= 16 &&
      candidate.mathstyleName === array.mathstyleName &&
      (JSON.stringify(candidate.style) === JSON.stringify(array.style) ||
        (defaultStyle(candidate) && defaultStyle(array)))
    );
  }
  const at = (r: number) => {
    const cell = parent.rows[r]?.[col];
    if (
      !cell ||
      (cell.length !== 2 &&
        !(cell.length === 3 && isLogicalConnector(cell[1].command)))
    )
      return undefined;
    const candidate = cell[cell.length - 1] as ArrayAtom;
    if (!compatible(candidate)) return undefined;
    return candidate;
  };
  if (at(row) !== array) return [array];
  const systems = [array];
  for (const step of [-1, 1]) {
    for (let i = row + step; ; i += step) {
      const cell = parent.rows[i]?.[col];
      if (
        cell?.length === 2 &&
        isLogicalConnector(cell[1].command) &&
        parent.colCount === 1
      )
        i += step;
      const neighbor = at(i);
      if (!neighbor) break;
      if (systems.length === 16) return [array];
      systems.push(neighbor);
    }
  }
  return systems;
}

function naturalLayout(
  array: ArrayAtom,
  context: Context,
  siblings?: MeasuredSystems
): Map<Cell, Box> | undefined {
  if (array.rowCount < 2) return undefined;
  const numeric =
    array.environmentName === 'array' &&
    array.colFormat.length === 1 &&
    array.colFormat[0]['align'] === 'r';
  if (
    !numeric &&
    !array.isCenteredPropositionStack &&
    ![
      'cases',
      'dcases',
      'rcases',
      'aligned',
      'align',
      'align*',
      'alignedat',
    ].includes(array.environmentName)
  )
    return undefined;
  if (
    array.colCount > 2 ||
    (array.colCount > 1 && array.environmentName.endsWith('cases'))
  )
    return undefined;

  const result = new Map<Cell, Box>();
  const render = (atoms: Cell) =>
    Atom.createBox(context, atoms, { type: 'ignore' }) ?? new Box(null);
  function align(rows: { cell: Cell; boxes: Box[] }[], termCount: number) {
    const widths: number[] = [];
    for (const { boxes } of rows) {
      boxes.forEach((b, col) => {
        widths[col] = Math.max(widths[col] ?? 0, b.width);
      });
    }
    for (const { cell, boxes } of rows) {
      boxes.forEach((b, col) => fit(b, widths[col], col % 2 === 0));
      const pairs: Box[] = [];
      for (let i = 0; i < boxes.length; i += 2) {
        const pair = new Box(boxes.slice(i, i + 2), {
          classes: numeric
            ? 'ML__decimal'
            : i < 2 * termCount
              ? 'ML__system-lane'
              : '',
        });
        // Reserve identical spacing even where an operand has been omitted.
        if (i > 0) {
          pair.left = context.getRegisterAsEm(
            i < 2 * termCount ? 'medmuskip' : 'thickmuskip'
          );
        }
        pairs.push(pair);
      }
      result.set(cell, new Box(pairs));
    }
  }

  if (numeric) {
    const decimals: { cell: Cell; point: number }[] = [];
    for (const [cell] of array.rows) {
      if (!cell || !plain(cell)) return undefined;
      const point = decimal(cell);
      if (point === undefined) return undefined;
      decimals.push({ cell, point });
    }
    if (!decimals.some(({ cell, point }) => cell.length > point))
      return undefined;
    align(
      decimals.map(({ cell, point }) => ({
        cell,
        boxes: [render(cell.slice(0, point)), render(cell.slice(point))],
      })),
      0
    );
    return result;
  }

  function alignEquations(rows: Equation[]) {
    if (rows.length < 2 || !rows.some((r) => r.terms.size > 1)) return;
    // The full order must be witnessed by a real row. No inferred sorting.
    const keys = [
      ...rows
        .reduce((a, b) => (a.terms.size >= b.terms.size ? a : b))
        .terms.keys(),
    ];
    for (const { terms, result } of rows) {
      // A variable on the other side of the equality was moved, not omitted.
      if (result.some((a) => a.type === 'mord' && keys.includes(a.value ?? '')))
        return;
      let last = -1;
      for (const key of terms.keys()) {
        const col = keys.indexOf(key);
        if (col <= last) return;
        last = col;
      }
    }

    align(
      rows.map(({ cell, terms, split, end }) => {
        let start = 0;
        const boxes: Box[] = [];
        for (const key of keys) {
          const i = terms.get(key);
          if (i === undefined) {
            boxes.push(new Box(null), new Box(null));
            continue;
          }
          boxes.push(render(cell.slice(start, i)), render([cell[i]]));
          start = i + 1;
        }
        if (!split) {
          const rel = render([cell[end]]);
          rel.right = context.getRegisterAsEm('thickmuskip');
          boxes.push(rel, render(cell.slice(end + 1)));
        }
        return { cell, boxes };
      }),
      keys.length
    );
  }

  const systems = adjacentSystems(array);
  if (systems.length > 1) {
    const rows = systems.flatMap((system) =>
      system.rows.map(([cell]) => cell && equation(cell))
    );
    // A shared order must already exist in the source. If coordination is
    // ambiguous each system can still align its own compatible rows.
    if (rows.every((r): r is Equation => !!r)) {
      alignEquations(rows);
      if (result.size) {
        for (const system of systems)
          if (system !== array) siblings?.set(system, result);
        return result;
      }
    }
  }
  let group: Equation[] = [];
  for (const [cell, next] of array.rows) {
    const row = cell ? equation(cell, next) : undefined;
    if (!row || (group.length && group[0].split !== row.split)) {
      alignEquations(group);
      group = [];
    }
    if (row) group.push(row);
  }
  alignEquations(group);
  return result.size ? result : undefined;
}

// The public insert path explicitly marks the normal variant. Parsed
// equivalents omit it. Both use the same fonts and inter-atom spacing.
function defaultStyle(atom: Atom): boolean {
  return Object.keys(atom.style).every(
    (key) => key === 'variant' && atom.style.variant === 'normal'
  );
}

function plain(cell: Cell): boolean {
  return (
    cell.length > 1 &&
    cell.every(
      (a) => a.mode === 'math' && defaultStyle(a) && !a.children.length
    )
  );
}
