The MathLive Solid wrapper provides a [SolidJS](https://www.solidjs.com/)
component for the `<math-field>` element. It works with Solid 1.x and 2.x.

## Getting Started

```bash
npm install mathlive
```

```tsx
import { createSignal } from 'solid-js';
import { Mathfield } from 'mathlive/solid';

export function App() {
  const [latex, setLatex] = createSignal('\\frac{1}{2}');
  return (
    <>
      <Mathfield
        aria-label="Formula"
        value={latex()}
        onInput={(ev) => setLatex(ev.currentTarget.value)}
      />
      <p>LaTeX: {latex()}</p>
    </>
  );
}
```

There is no need to import `mathlive` separately.

### Props

- `value`: the content of the mathfield, as a LaTeX string. The mathfield is
  updated when it changes, without dispatching an `input` event. When it is the
  value that was just typed, the caret does not move.
- The options of the mathfield, for example `smartFence`, `readOnly`,
  `mathVirtualKeyboardPolicy`, `macros`, `inlineShortcuts` or `menuItems`. There
  is no need to wait for the mathfield to be mounted to set them. An option that
  goes back to `undefined` gets its original setting.
- `class`, `style`, `id`, `title`, `tabIndex`, and any `aria-*` or `data-*`
  attribute. `class` is a string.
- `ref`: use it to call the methods of the
  [`MathfieldElement`](https://mathlive.io/mathfield/api/), for example
  `insert()` or `executeCommand()`.

### Events

The handlers receive the original event.

| Prop                                       | Event                                      |
| ------------------------------------------ | ------------------------------------------ |
| `onBeforeInput`, `onInput`, `onChange`     | `beforeinput`, `input`, `change`           |
| `onFocus`, `onBlur`                        | `focus`, `blur`                            |
| `onMoveOut`                                | `move-out`                                 |
| `onSelectionChange`, `onModeChange`        | `selection-change`, `mode-change`          |
| `onUndoStateChange`                        | `undo-state-change`                        |
| `onReadAloudStatusChange`                  | `read-aloud-status-change`                 |
| `onMount`, `onUnmount`                     | `mount`, `unmount`                         |
| Other native events, for example `onPaste` | The name in lowercase, for example `paste` |

### Server-side Rendering

A mathfield can only be created in a browser. With SolidStart, load the
component with `clientOnly()`.
