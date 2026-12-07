import { Atom } from '../core/atom-class';
import type { ElementInfo, Offset, Range } from '../public/core-types';
import { OriginValidator } from '../public/options';
import { _Mathfield } from './mathfield-private';

export type Rect = {
  top: number;
  bottom: number;
  left: number;
  right: number;
};

/**
 * Checks if the argument is a valid Mathfield.
 * After a Mathfield has been destroyed (for example by calling `dispose()`
 * the Mathfield is no longer valid. However, there may be some pending
 * operations invoked via requestAnimationFrame() for example, that would
 * need to ensure the mathfield is still valid by the time they're executed.
 */
export function isValidMathfield(mf: _Mathfield): boolean {
  return mf.element?.mathfield === mf;
}

/**
 * Return the element which has the caret
 */
function findElementWithCaret(element: Element): Element | null {
  return (
    element.querySelector('.ML__caret') ??
    element.querySelector('.ML__text-caret') ??
    element.querySelector('.ML__latex-caret')
  );
}

/**
 * Return the (x,y) client coordinates of the caret in viewport coordinates
 */
export function getCaretPoint(
  element: Element
): { x: number; y: number; height: number } | null {
  const caret = findElementWithCaret(element);
  if (!caret) return null;
  const bounds = caret.getBoundingClientRect();
  return {
    x: bounds.right,
    y: bounds.bottom,
    height: bounds.height,
  };
}

function branchId(atom: Atom): string {
  if (!atom.parent) return 'root';
  let result = atom.parent.id ?? '';
  result +=
    typeof atom.parentBranch === 'string'
      ? '-' + atom.parentBranch
      : `-${atom.parentBranch![0]}/${atom.parentBranch![0]}`;
  return result;
}

export function adjustForScrolling(
  mathfield: _Mathfield,
  rect: Rect | null,
  scaleFactor: number
): Rect | null {
  if (!rect) return null;
  const fieldRect = mathfield.field!.getBoundingClientRect();
  const w = rect.right - rect.left;
  const h = rect.bottom - rect.top;
  const left = Math.ceil(
    rect.left - fieldRect.left + mathfield.field.scrollLeft * scaleFactor
  );

  const top = Math.ceil(rect.top - fieldRect.top);
  return { left, right: left + w, top, bottom: top + h };
}

function getNodeBounds(node: Element): Rect {
  let target: Element = node;
  let bounds = target.getBoundingClientRect();

  // If the node has no height (for example an empty cell), walk up the DOM
  // tree to find an ancestor that contributes layout so we can anchor the
  // selection highlight to the line box rather than collapsing to the origin.
  while (
    bounds.bottom === bounds.top &&
    target.parentElement instanceof Element
  ) {
    target = target.parentElement;
    bounds = target.getBoundingClientRect();
    if (bounds.bottom !== bounds.top) break;
  }

  const styles = getComputedStyle(target as Element);
  const marginRight = parseInt(styles.marginRight);
  let width = bounds.right - bounds.left;
  let height = bounds.bottom - bounds.top;

  if (width === 0 || !Number.isFinite(width)) {
    const computedWidth = parseFloat(styles.width);
    if (Number.isFinite(computedWidth) && computedWidth > 0)
      width = computedWidth;
    else if (target instanceof HTMLElement && target.offsetWidth > 0)
      width = target.offsetWidth;
  }

  if (height === 0 || !Number.isFinite(height)) {
    const computedHeight = parseFloat(styles.height);
    if (Number.isFinite(computedHeight) && computedHeight > 0)
      height = computedHeight;
    else if (target instanceof HTMLElement && target.offsetHeight > 0)
      height = target.offsetHeight;
  }

  const result: Rect = {
    top: bounds.top - 1,
    bottom: bounds.top - 1 + height,
    left: bounds.left,
    right: bounds.left + width - 1 + marginRight,
  };
  if (node.children.length === 0 || node.tagName.toUpperCase() === 'SVG')
    return result;

  for (const child of node.children) {
    if (
      child.nodeType === 1 &&
      'atomId' in (child as HTMLElement).dataset &&
      !child.classList.contains('ML__pstrut')
    ) {
      const r: Rect = getNodeBounds(child);
      result.left = Math.min(result.left, r.left);
      result.right = Math.max(result.right, r.right);
      result.top = Math.min(result.top, r.top);
      result.bottom = Math.max(result.bottom, r.bottom);
    }
  }

  return result;
}

export function getAtomBounds(mathfield: _Mathfield, atom: Atom): Rect | null {
  if (!atom.id) return null;
  let result: Rect | null = mathfield.atomBoundsCache?.get(atom.id) ?? null;
  if (result !== null) return result;
  const nodes = mathfield.field.querySelectorAll(`[data-atom-id="${atom.id}"]`);
  const nodeList = Array.from(nodes);

  // For prompts, explicitly find and measure the overlay box (.ML__prompt)
  // to ensure its full bounds (including padding) are included
  if (atom.type === 'prompt') {
    for (const node of nodeList) {
      if (node.classList.contains('ML__prompt-atom')) {
        // This is the outer container - look for the overlay inside it
        const overlay = node.querySelector('.ML__prompt');
        if (overlay) {
          const overlayBounds = getNodeBounds(overlay as HTMLElement);
          if (!result) result = overlayBounds;
          else {
            result.left = Math.min(result.left, overlayBounds.left);
            result.right = Math.max(result.right, overlayBounds.right);
            result.top = Math.min(result.top, overlayBounds.top);
            result.bottom = Math.max(result.bottom, overlayBounds.bottom);
          }
        }
      }
    }
  }

  for (const node of nodeList) {
    const bounds = getNodeBounds(node as HTMLElement);
    if (!result) result = bounds;
    else {
      result.left = Math.min(result.left, bounds.left);
      result.right = Math.max(result.right, bounds.right);
      result.top = Math.min(result.top, bounds.top);
      result.bottom = Math.max(result.bottom, bounds.bottom);
    }
  }
  if (mathfield.atomBoundsCache) {
    if (result) mathfield.atomBoundsCache.set(atom.id, result);
    else mathfield.atomBoundsCache.delete(atom.id);
  }
  return result ?? null;
}

export function getRangeBoundingRect(mf: _Mathfield, range: Range): Rect {
  const [start, end] = range;

  // Inspect each bounding rect, and calculate the maximum
  // top, bottom, left, and right
  let result: Rect | null = null;
  for (let i = start; i <= end; i++) {
    const bounds = getAtomBounds(mf, mf.model.at(i));
    if (bounds) {
      if (!result) result = bounds;
      else {
        result.top = Math.min(result.top, bounds.top);
        result.bottom = Math.max(result.bottom, bounds.bottom);
        result.left = Math.min(result.left, bounds.left);
        result.right = Math.max(result.right, bounds.right);
      }
    }
  }

  return result ?? { top: 0, bottom: 0, left: 0, right: 0 };
}

/*
 * Return an array of bounds for the specified range, at most
 * one rect per branch (and per line, if the content wraps).
 */
function getRangeBounds(
  mathfield: _Mathfield,
  range: Range,
  options?: { excludeAtomsWithBackground?: boolean }
): Rect[] {
  // The key of the map is a 'branchId', i.e. "atom id + branch"
  const rects = new Map<string, Rect[]>();

  // Logic to accommodate mathfield hosted in an isotropically
  // scale-transformed element.
  // Without this, the selection indicator will not be in the right place.

  // 1. Inquire how big the mathfield thinks it is
  const field = mathfield.field;
  const offsetWidth = field.offsetWidth;

  // 2. Get the actual screen width of the box
  const actualWidth = Math.floor(field.getBoundingClientRect().width);

  // 3. Divide the two to get the scale factor
  let scaleFactor = actualWidth / offsetWidth;
  scaleFactor = isNaN(scaleFactor) ? 1 : scaleFactor;

  for (const atom of mathfield.model.getAtoms(range, {
    includeChildren: true,
  })) {
    if (options?.excludeAtomsWithBackground && atom.style.backgroundColor)
      continue;

    // When the content wraps, the root spans all the lines
    if (mathfield.options.wrap && !atom.parent) continue;

    const bounds = adjustForScrolling(
      mathfield,
      getAtomBounds(mathfield, atom),
      scaleFactor
    );
    if (bounds) {
      const id = branchId(atom);
      const lines = rects.get(id) ?? [];
      const r = mathfield.options.wrap
        ? lines.find((x) => bounds.top < x.bottom && bounds.bottom > x.top)
        : lines[0];
      if (r) {
        r.left = Math.min(r.left, bounds.left);
        r.right = Math.max(r.right, bounds.right);
        r.top = Math.min(r.top, bounds.top);
        r.bottom = Math.max(r.bottom, bounds.bottom);
      } else rects.set(id, [...lines, bounds]);
    }
  }

  return [...rects.values()].flat();
}

export function getSelectionBounds(
  mathfield: _Mathfield,
  options?: { excludeAtomsWithBackground?: boolean }
): Rect[] {
  return mathfield.model.selection.ranges.reduce(
    (acc: Rect[], x) => acc.concat(...getRangeBounds(mathfield, x, options)),
    []
  );
}

export function validateOrigin(
  origin: string,
  originValidator: OriginValidator
): boolean {
  // '*' is a targetOrigin wildcard, never a sender's origin. Opaque origins
  // all serialize to 'null' and must not pass a same-origin comparison.
  if (!origin || origin === '*') return false;
  if (originValidator === 'none') return true;

  if (originValidator === 'same-origin')
    return origin !== 'null' && origin === window.origin;

  if (typeof originValidator === 'function') return originValidator(origin);

  return false;
}

/**
 * Calculates a DOMRect like getBoundingClientRect
 * but excluding any CSS transforms
 */
export function getLocalDOMRect(el: HTMLElement): DOMRect {
  let offsetTop = 0;
  let offsetLeft = 0;
  const width = el.offsetWidth;
  const height = el.offsetHeight;
  while (el instanceof HTMLElement) {
    offsetTop += el.offsetTop;
    offsetLeft += el.offsetLeft;
    el = el.offsetParent as HTMLElement;
  }

  return new DOMRect(offsetLeft, offsetTop, width, height);
}

export function getElementInfo(
  mf: _Mathfield | undefined | null,
  offset: Offset
): ElementInfo | undefined {
  if (!mf) return undefined;

  const atom = mf.model.at(offset);
  if (!atom) return undefined;

  const result: ElementInfo = {};

  const bounds = getAtomBounds(mf, atom);
  if (bounds) {
    result.bounds = new DOMRect(
      bounds.left,
      bounds.top,
      bounds.right - bounds.left,
      bounds.bottom - bounds.top
    );
  }

  result.depth = atom.treeDepth - 2;

  result.style = atom.style;

  // Look for some 'htmlData' in the atom or its ancestors
  let a: undefined | Atom = atom;
  while (a) {
    if (a.command === '\\htmlData' && a.args && typeof a.args[0] === 'string') {
      const entries = a.args[0].split(',');
      for (const entry of entries) {
        const matched = entry.match(/([^=]+)=(.+$)/);
        if (matched) {
          const key = matched[1].trim().replace(/ /g, '-');
          if (key) {
            if (!result.data) result.data = {};
            result.data[key] = matched[2];
          }
        } else {
          const key = entry.trim().replace(/ /g, '-');
          if (key) {
            if (!result.data) result.data = {};
            result.data[key] = undefined;
          }
        }
      }
    }

    if (a.command === '\\htmlId' || a.command === '\\cssId') {
      if (!result.id && a.args && typeof a.args[0] === 'string')
        result.id = a.args[0];
    }
    a = a.parent;
  }

  if (atom.mode === 'math' || atom.mode === 'text')
    result.latex = Atom.serialize([atom], { defaultMode: 'math' });

  return result;
}

export function getHref(mf: _Mathfield, offset: Offset): string {
  let a: Atom | undefined = mf.model.at(offset);
  while (a) {
    if (a.command === '\\href') {
      const url = a.args[0];
      if (typeof url === 'string') return url;
    }

    a = a.parent;
  }
  return '';
}
