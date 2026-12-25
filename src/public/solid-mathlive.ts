/**
 * A [SolidJS](https://www.solidjs.com/) component for the mathfield.
 *
 * ```tsx
 * import { createSignal } from 'solid-js';
 * import { Mathfield } from 'mathlive/solid';
 *
 * function App() {
 *   const [latex, setLatex] = createSignal('x^2');
 *   return (
 *     <Mathfield
 *       value={latex()}
 *       onInput={(ev) => setLatex(ev.currentTarget.value)}
 *     />
 *   );
 * }
 * ```
 *
 * It works with Solid 1.x and 2.x.
 */

import 'mathlive';
import * as Solid from 'solid-js';

import type { MathfieldElement, MoveOutEvent } from './mathfield-element';

type Handler<E extends Event = Event> = (
  ev: E & { currentTarget: MathfieldElement }
) => void;

/** The properties of the element that can be passed as props. */
type MathfieldOptions = Partial<
  Pick<
    MathfieldElement,
    | 'backgroundColorMap'
    | 'colorMap'
    | 'defaultMode'
    | 'disabled'
    | 'environmentPopoverPolicy'
    | 'inlineShortcutTimeout'
    | 'inlineShortcuts'
    | 'keybindings'
    | 'letterShapeStyle'
    | 'macros'
    | 'mathModeSpace'
    | 'mathVirtualKeyboardPolicy'
    | 'maxMatrixCols'
    | 'menuItems'
    | 'minFontScale'
    | 'onExport'
    | 'onInlineShortcut'
    | 'onInsertStyle'
    | 'onScrollIntoView'
    | 'placeholder'
    | 'placeholderSymbol'
    | 'popoverPolicy'
    | 'readOnly'
    | 'registers'
    | 'removeExtraneousParentheses'
    | 'scriptDepth'
    | 'smartFence'
    | 'smartMode'
    | 'smartSuperscript'
  >
>;

export interface MathfieldProps extends MathfieldOptions {
  /** The content of the mathfield, as a LaTeX string. */
  value?: string;
  /** Called with the element when it is created. */
  ref?: MathfieldElement | ((el: MathfieldElement) => void);

  id?: string;
  class?: string;
  style?: string | Record<string, string | undefined>;
  title?: string;
  tabIndex?: number;

  onBeforeInput?: Handler<InputEvent>;
  onInput?: Handler<InputEvent>;
  onChange?: Handler;
  onFocus?: Handler<FocusEvent>;
  onBlur?: Handler<FocusEvent>;
  onKeyDown?: Handler<KeyboardEvent>;
  onSelectionChange?: Handler;
  onModeChange?: Handler;
  onUndoStateChange?: Handler<
    CustomEvent<{ type: 'undo' | 'redo' | 'snapshot' }>
  >;
  onReadAloudStatusChange?: Handler;
  onMoveOut?: Handler<CustomEvent<MoveOutEvent>>;
  onMount?: Handler;
  onUnmount?: Handler;

  /** Other attributes and native events, e.g. `aria-label` or `onPaste`. */
  [key: string]: unknown;
}

// Solid 2 runs the reads and the writes of an effect in separate functions.
// Solid 1 has a single one, and uses the second argument as an initial value.
type Effect = {
  <T>(compute: () => T, apply: (value: T) => void): void;
  (fn: () => void): void;
};
const createEffect = Solid.createEffect as unknown as Effect;
const SPLIT_EFFECTS = 'onSettled' in Solid;

function watch<T>(compute: () => T, apply: (value: T) => void): void {
  if (SPLIT_EFFECTS) createEffect(compute, apply);
  else {
    createEffect(() => {
      const value = compute();
      Solid.untrack(() => apply(value));
    });
  }
}

// The names of the mathfield events that are not a lowercased prop name
const EVENTS: Record<string, string> = {
  onSelectionChange: 'selection-change',
  onModeChange: 'mode-change',
  onUndoStateChange: 'undo-state-change',
  onReadAloudStatusChange: 'read-aloud-status-change',
  onMoveOut: 'move-out',
};

function setStyle(el: HTMLElement, style: unknown): void {
  if (!style || typeof style === 'string') {
    el.style.cssText = (style as string) ?? '';
    return;
  }
  el.style.cssText = '';
  for (const [name, value] of Object.entries(style as Record<string, string>))
    if (value != null) el.style.setProperty(name, value);
}

export function Mathfield(props: MathfieldProps): MathfieldElement {
  // There is no mathfield on the server: render this component on the client.
  if (typeof document === 'undefined')
    return undefined as unknown as MathfieldElement;

  const el = document.createElement('math-field') as MathfieldElement;
  let current: Record<string, unknown> = {};
  const defaults: Record<string, unknown> = {};
  const listening = new Set<string>();
  let mounted = false;

  const setProperty = (key: string, value: unknown) => {
    // A prop that goes back to `undefined` restores the original setting
    if (!(key in defaults)) {
      if (value === undefined) return;
      defaults[key] = el[key];
    }
    el[key] = value === undefined ? defaults[key] : value;
  };

  const set = (key: string, value: unknown) => {
    if (key === 'value') {
      // Leave the field alone when this is its own change coming back, so that
      // the caret does not move, and do not report a change made by the app.
      if (value !== undefined && value !== el.value)
        el.setValue(String(value ?? ''), { silenceNotifications: true });
    } else if (key === 'class') el.className = (value as string) ?? '';
    else if (key === 'style') setStyle(el, value);
    else if (key in HTMLElement.prototype) setProperty(key, value);
    else if (key in el) {
      // The options of a mathfield are not available until it is mounted
      if (mounted) setProperty(key, value);
    } else if (/^on[A-Z]/.test(key)) {
      if (listening.has(key)) return;
      listening.add(key);
      // Look up the handler for each event, so that it can change
      el.addEventListener(EVENTS[key] ?? key.slice(2).toLowerCase(), (ev) =>
        (current[key] as ((ev: Event) => void) | undefined)?.(ev)
      );
    } else if (value == null) el.removeAttribute(key);
    else el.setAttribute(key, String(value));
  };

  const read = () => {
    const next: Record<string, unknown> = {};
    for (const key of Object.keys(props))
      if (key !== 'ref' && key !== 'children') next[key] = props[key];
    return next;
  };

  const apply = (next: Record<string, unknown>) => {
    const previous = current;
    current = next;
    for (const key of new Set([...Object.keys(previous), ...Object.keys(next)]))
      if (previous[key] !== next[key]) set(key, next[key]);
  };

  // This is dispatched in a microtask after the element is connected, so the
  // options are in place before it is painted. This listener is added before
  // the one for the `onMount` prop, which can rely on them.
  el.addEventListener('mount', () => {
    mounted = true;
    for (const [key, value] of Object.entries(current))
      if (key !== 'value') set(key, value);
  });
  el.addEventListener('unmount', () => {
    mounted = false;
  });

  Solid.untrack(() => {
    apply(read());
    // The compiler turns `ref={variable}` into a function. Solid 2 also
    // accepts an array of them.
    for (const ref of [props.ref].flat())
      if (typeof ref === 'function') ref(el);
  });
  watch(read, apply);

  return el;
}

export default Mathfield;
