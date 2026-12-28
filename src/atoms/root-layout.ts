import { Atom } from '../core/atom-class';
import { Context } from '../core/context';
import { applyInterBoxSpacing } from '../core/inter-box-spacing';
import type { Box } from '../core/box';
import type { ArrayAtom } from './array';

const renderCache = new WeakMap<
  Context,
  WeakMap<
    ArrayAtom,
    { revision: number; styles: Map<string, Map<ArrayAtom, number>> }
  >
>();

// Box.width predates inter-box skips. Account for the newly inserted native
// spacing without modifying those measured boxes or applying spacing twice.
export function spacingWidth(box: Box): number {
  if (box.type === 'skip') return Math.ceil(box.width * 100) / 100;
  // Explicit thick spaces in logical macros are sized by core.less (5mu).
  if (box.classes === 'ML__thickspace') return 5 / 18;
  if (box.hasExplicitWidth) return 0;
  const margins = (['margin-left', 'margin-right'] as const).reduce(
    (sum, key) => {
      const value = box.cssProperties?.[key];
      return sum + (value?.endsWith('em') ? Number.parseFloat(value) : 0);
    },
    0
  );
  return (
    ((box.children?.reduce((sum, b) => sum + spacingWidth(b), 0) ?? 0) +
      margins) *
    box.scale
  );
}

/** Couple comment starts, never the mathematical columns of separate roots. */
export function rootCommentPadding(
  target: ArrayAtom,
  context: Context
): number | undefined {
  const owner = target.parent as ArrayAtom | undefined;
  if (owner?.type !== 'array' || !owner.isRootPropositionStack)
    return undefined;
  let renderContext = context;
  while (renderContext.parent) renderContext = renderContext.parent;
  let owners = renderCache.get(renderContext);
  if (!owners) {
    owners = new WeakMap();
    renderCache.set(renderContext, owners);
  }
  let entry = owners.get(owner);
  if (entry?.revision !== owner.changeCounter) {
    entry = { revision: owner.changeCounter, styles: new Map() };
    owners.set(owner, entry);
  }
  const signature = JSON.stringify([target.mathstyleName, target.style]);
  const cached = entry.styles.get(signature);
  if (cached) return cached.get(target);
  const starts = new Map<ArrayAtom, number>();
  for (const row of owner.rows) {
    const content = row[0]?.filter((a) => a.type !== 'first') ?? [];
    const group = content[0] as ArrayAtom | undefined;
    if (
      content.length !== 1 ||
      group?.type !== 'array' ||
      group.environmentName !== 'alignedat' ||
      group.colCount < 4 ||
      group.mathstyleName !== target.mathstyleName ||
      JSON.stringify(group.style) !== JSON.stringify(target.style)
    )
      continue;
    const cellContext = new Context(
      { parent: context, mathstyle: group.mathstyleName },
      group.style
    );
    const widths: number[] = [];
    let prefixWidth: number | undefined;
    let eligible = true;
    for (const cells of group.rows) {
      const last = group.colCount - 1;
      const comment = cells[last]?.filter((a) => a.type !== 'first') ?? [];
      if (
        cells[last - 1]?.some((a) => a.type !== 'first') ||
        comment.some((a) => a.mode !== 'text' && a.type !== 'spacing')
      ) {
        eligible = false;
        break;
      }
      const firstText = comment.findIndex((a) => a.mode === 'text');
      if (firstText >= 0) {
        const width =
          Atom.createBox(cellContext, comment.slice(0, firstText), {
            type: 'ignore',
          })?.width ?? 0;
        if (
          prefixWidth !== undefined &&
          Math.abs(prefixWidth - width) > 0.001
        ) {
          eligible = false;
          break;
        }
        prefixWidth = width;
      }
      for (let col = 0; col < last; col++) {
        const box = Atom.createBox(cellContext, cells[col], { type: 'ignore' });
        if (box) applyInterBoxSpacing(box, cellContext);
        widths[col] = Math.max(
          widths[col] ?? 0,
          box ? box.width + spacingWidth(box) : 0
        );
      }
    }
    if (!eligible || prefixWidth === undefined) continue;
    const sep = group.arraycolsep ?? context.getRegisterAsEm('arraycolsep');
    let start = prefixWidth;
    let col = 0;
    let previousContent = false;
    let first = !group.leftDelim;
    for (const format of group.colFormat) {
      if ('align' in format) {
        start += previousContent ? 2 * sep : first ? sep : 0;
        if (col === group.colCount - 1) break;
        start += widths[col++] ?? 0;
        previousContent = true;
        first = false;
      } else if ('gap' in format && typeof format.gap === 'number') {
        start += format.gap;
        previousContent = false;
        first = false;
      } else {
        eligible = false;
        break;
      }
    }
    if (eligible) starts.set(group, start);
  }
  const max = Math.max(0, ...starts.values());
  const padding = new Map(
    Array.from(starts, ([group, start]) => [group, max - start])
  );
  entry.styles.set(signature, padding);
  return padding.get(target);
}
