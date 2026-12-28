import { ArrayAtom } from '../atoms/array';
import { rootRowComment, lastMathCellComment } from '../atoms/root-comment';
import type { _Mathfield } from './mathfield-private';

function textStart(text: HTMLElement): number {
  const range = document.createRange();
  range.selectNodeContents(text);
  const bounds = range.getBoundingClientRect();
  // An actually empty text node has no Range rectangle (all zeros). Its
  // native bound span still locates the real insertion boundary.
  return bounds.width || bounds.height
    ? bounds.left
    : text.getBoundingClientRect().left;
}

/** Refine the native Box estimate with the loaded font's actual glyph advances.
 * This changes only existing empty comment spacer boxes. Source, Atom ownership,
 * row/column topology and selection/history never depend on DOM measurements.
 */
export function refineRootCommentLayout(mathfield: _Mathfield): void {
  const field = mathfield.field;
  if (!field) return;
  const board = mathfield.model.root.body?.find(
    (a) => a instanceof ArrayAtom && a.isRootPropositionStack
  ) as ArrayAtom | undefined;
  if (board?.colCount !== 1) return;
  const centered = board.isCenteredPropositionStack;
  const owner =
    centered && board.id
      ? field.querySelector<HTMLElement>(`[data-atom-id="${board.id}"]`)
      : null;
  const column =
    owner &&
    Array.from(owner.children).find((e) => e.classList.contains('col-align-c'));
  if (centered && !column) return;
  const groups: { owner: HTMLElement; last: HTMLElement }[] = [];
  const entries: {
    text: HTMLElement;
    spacer: HTMLElement;
    inline: boolean;
    partition: string;
  }[] = [];
  for (const cells of board.rows) {
    const cell = cells[0]!;
    const inline = centered && rootRowComment(board, cell);
    if (inline) {
      const atom = cell[inline.textStart];
      const text = atom.id
        ? field.querySelector<HTMLElement>(`[data-atom-id="${atom.id}"]`)
        : null;
      const spacer = text?.closest<HTMLElement>('.ML__root-comment-zone');
      if (text && spacer)
        entries.push({ text, spacer, inline: true, partition: '' });
      continue;
    }
    const parts = cell.slice(1),
      group = parts[0];
    if (parts.length !== 1 || !(group instanceof ArrayAtom) || !group.id)
      continue;
    const groupOwner = field.querySelector<HTMLElement>(
      `[data-atom-id="${group.id}"]`
    );
    if (!groupOwner?.classList.contains('ML__root-comments')) continue;
    const partition = centered
      ? ''
      : JSON.stringify([group.mathstyleName, group.style]);
    const lastCol = group.colCount - 1;
    let lastMathColumn: HTMLElement | undefined;
    if (centered) {
      const columns = Array.from(groupOwner.children).filter((e) =>
        /^col-align-/.test(e.className)
      ) as HTMLElement[];
      if (columns.length !== group.colCount || columns.length < 4) continue;
      lastMathColumn = columns[columns.length - 3];
    }
    for (const row of group.rows) {
      const tail = lastMathCellComment(group, row[lastCol]!);
      // Inline annotation boxes already contribute zero intrinsic width.
      if (tail) lastMathColumn = undefined;
      const textAtom = tail
        ? row[lastCol]![tail.textStart]
        : row[lastCol]?.find((a) => a.mode === 'text');
      const sentinel = row[group.colCount - 2]?.[0];
      if (!centered && !sentinel?.id) continue;
      const text = textAtom?.id
        ? field.querySelector<HTMLElement>(`[data-atom-id="${textAtom.id}"]`)
        : null;
      const spacer = tail
        ? text?.closest<HTMLElement>('.ML__root-comment-zone')
        : sentinel?.id
          ? field.querySelector<HTMLElement>(`[data-atom-id="${sentinel.id}"]`)
              ?.parentElement
          : null;
      if (
        text &&
        spacer &&
        groupOwner.contains(text) &&
        groupOwner.contains(spacer)
      )
        entries.push({ text, spacer, inline: !!tail, partition });
    }
    if (lastMathColumn)
      groups.push({ owner: groupOwner, last: lastMathColumn });
  }
  if (!entries.length || !field.offsetWidth) return;
  const scale = field.getBoundingClientRect().width / field.offsetWidth;
  if (!Number.isFinite(scale) || scale <= 0) return;
  for (const e of entries) {
    if (e.inline) e.spacer.style.marginLeft = '0px';
    else e.spacer.style.width = '0px';
  }
  // The actual last mathematical column defines a nested group's width. Its
  // annotation columns stay native children but cannot recenter the math.
  if (owner) owner.style.paddingRight = '';
  for (const g of groups) g.owner.style.width = '';
  const widths = groups.map(
    (g) =>
      (g.last.getBoundingClientRect().right -
        g.owner.getBoundingClientRect().left) /
      scale
  );
  groups.forEach((g, i) => {
    g.owner.style.display = 'inline-block';
    g.owner.style.width = `${widths[i]}px`;
  });
  // Centered rows share one text column. Other groups align only within
  // their own math style. Measure every start before changing any spacer.
  const maxima = new Map<string, number>();
  if (column) maxima.set('', column.getBoundingClientRect().right);
  const starts = entries.map(({ text, partition }) => {
    const start = textStart(text);
    maxima.set(partition, Math.max(maxima.get(partition) ?? -Infinity, start));
    return start;
  });
  entries.forEach(({ spacer, partition, inline }, i) => {
    const padding = `${Math.max(0, maxima.get(partition)! - starts[i]) / scale}px`;
    if (inline) spacer.style.marginLeft = padding;
    else spacer.style.width = padding;
  });

  // Reserve the visible extent outside the centered column. Including it
  // inside the column would move the math when a comment changes length.
  if (owner && column) {
    const range = document.createRange();
    range.selectNodeContents(column);
    const overflow =
      range.getBoundingClientRect().right -
      column.getBoundingClientRect().right;
    if (overflow > 0) owner.style.paddingRight = `${overflow / scale}px`;
  }
}
