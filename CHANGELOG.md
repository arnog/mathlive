## 0.112.1 _2026-12-28_

### Security

- Fixed a browser freeze when parsing malformed `\bbox` options.

### Parsing

- LaTeX validation and rendering now enforce the same limits of 32,768 UTF-16
  code units per input and 32,768 tokens including macro expansions. Nesting
  and macro expansion depth are each limited to 128 levels, including the
  outermost parse. Exceeding a limit raises `LatexResourceLimitError`.
- Fixed premature truncation of long string arguments and improved detection
  of stalled parsing after lookahead.

## 0.112.0 _2026-12-28_

### Breaking Changes

- MathLive now runs only in the browser. The Node.js entry point and
  `mathlive/ssr` have been removed. In applications with server-rendered pages,
  load `mathlive` on the client with `await import('mathlive')`.
- Removed the standalone `convertLatexToMarkup()`, `convertLatexToMathMl()`,
  `convertLatexToSpeakableText()`, `convertLatexToAsciiMath()`,
  `convertAsciiMathToLatex()`, and `validateLatex()` exports. Use `<math-span>`
  or `<math-div>` for display, including `format="ascii-math"` for AsciiMath
  input. On a mathfield, use `getValue()` with the desired output format and
  read `errors` for syntax diagnostics.

### Security

- Fixed two parser hangs when reading numeric and optional arguments.

### New Features

- Use `\substack` and the `subarray` environment for multiline limits, such as
  `\sum_{\substack{i<j\\j<n}}`. (#3118 by @shupphar)

### Editing and Keyboard Input

- **#3128** Backspace at the start of an editable `\operatorname` moves the
  caret before the operator and preserves its name.
- **#3129** Each virtual keyboard key now has a unique ID, preventing a key from
  triggering another key's action.
- **#3099** Applying a second exponent preserves the original base and its
  scripts. Editing a base also keeps multi-digit numbers and grouped expressions
  together. (#3113 by @davidsusu and #3167 by @JoHandong)
- **#3084**, **#3109** Completing a command such as `\overline` or `\sqrt`
  places the caret inside its empty argument. (#3164 by @JoHandong)
- **#3141**, **#3178** Smart fences preserve nested parentheses and no longer
  leave a stray closing delimiter inside fractions. (#3145 by @rayw-lab and
  #3188 by @karthik5033)
- **#2933**, **#3122** The caret stays after an operator when its final limit is
  deleted and can move past invisible delimiters on repeated deletion. (#3190 by
  @Mikeyp170 and #3165 by @JoHandong)
- **#3125** Redo restores successful edits. (#3163 by @JoHandong)
- **#3151** A shortcut removed with Backspace stays deleted when typing resumes.
  (#3153 by @stufro)
- **#3095** Typing plus and minus on a numeric keypad triggers the plus-minus
  shortcut. (#3170 by @JoHandong)
- **#3058** Starting IME composition in a selected placeholder preserves the
  surrounding fraction or radical. (#3174 by @JoHandong)
- Fixed caret input on German Mac keyboards. (#3137 by @HerrNiklasRaab)

### Conversion and Accessibility

- **#3139**, **#3121** Unrecognized ASCIIMath input no longer overflows the
  stack. MathML uses an XML-compatible not-equal sign, preserves barless
  fractions and keeps implicit multiplication and function application outside
  script nodes. (#3192 by @glime32 and #3168, #3169, #3161 and #3177 by
  @JoHandong)
- **#2925** Extensible arrows and braces now produce valid MathML. (#3187 by
  @Ali-Karaki)
- **#3183**, **#3148** Spoken output includes overlines, underlines and
  over-arrows. Plain announcements omit speech markup. (#3186 by @MAmmaadTehseen
  and #3149 by @yucheng-du)
- **#3156**, **#3073** Accessible names on `<math-span>` and `<math-div>` follow
  content changes. The live region no longer adds scrollable space. (#3158 by
  @tsuji-riya and #3171 by @JoHandong)

### Rendering and LaTeX

- **#3147** Nested superscripts and subscripts reuse base measurements within a
  layout pass, avoiding exponential rendering time.
- **#3181** Stretchy accents are centered over the base. (#3184 by @Boulea7)
- `\left\|` and `\right\|` draw double bars. Long horizontal arrow commands no
  longer consume the next argument. (#3115 and #3116 by @shupphar)
- **#3140** Serialized macros such as `\pmod` stay separate from unbraced
  arguments. (#3146 by @rayw-lab)
- **#3150** In math mode, `\~` produces a tilde and leaves the next character
  intact. (#3152 by @stufro)

- **#864**, **#1697** The notation of `\enclose` (box, rounded box, circle,
  strikes, arrows) is now sized and positioned to its content as laid out by the
  browser. Previously, it used the width computed by MathLive, which does not
  include the spacing around binary and relational operators and overestimates
  fractions, and the padding was all below the content. As a result, the box was
  too narrow for `x+1` (the `1` overlapped the border), too wide for
  `\frac{1}{2}`, and the horizontal strike was drawn as an underline. In a
  mathfield, the notation no longer moves when the caret is inside it. (#3108 by
  @Zahara-Nour)

### Focus, Touch and Appearance

- **#3111** Fixed the menu of a mathfield staying open after a click outside of
  it when an ancestor of the mathfield had a `transform`, `filter`,
  `mask-image`, `clip-path` or `contain: paint`, or when the click was on the
  mathfield itself, including on the menu toggle. (#3110 by @JamMaster1999)
- **#3123**, **#3154** Tapping next to a fraction positions the caret at the
  tap. Pointer capture is released only when active. (#3193 by @glime32 and
  #3166 by @JoHandong)
- **#3124** Explicitly blurring a field prevents it from reclaiming focus. Focus
  restoration also cleans up its document listeners. (#3162 by @JoHandong and
  #3138 by @chillenious)
- Reduced unwanted scrolling on iOS and improved virtual keyboard placement in
  mobile Chrome. (#3096 and #3098 by @aeifn)
- An explicit light theme overrides a dark system preference. Virtual keyboard
  colors respect theme variables and containment highlighting clears when focus
  leaves a field. (#3126 by @SybelBlue, #3127 by @KevinSpek and #3120 by
  @manstie)

## 0.111.2 _2026-10-31_

### Security

- Virtual keyboard, proxy and mathfield messages now default to same-origin
  validation. Cross-origin integrations must explicitly allow their trusted peer
  origins. Proxy responses and mathfield commands are accepted only from the
  expected keyboard window; unrelated messages are silently ignored.
- Cross-window keyboard settings can select built-in layouts but cannot supply
  custom layouts or keycap overrides, even with origin validation disabled.
  Configure custom HTML layouts directly in the keyboard's host window.
- State-changing messages are bound to the connected mathfield window. A `show`
  or settings message cannot select a new command recipient, and another frame
  cannot take over while the keyboard is visible.
- Same-origin validation no longer equates unrelated opaque (`"null"`) origins
  or accepts a wildcard as a sender's origin.

## 0.111.1 _2026-10-09_

### Security Advisories

- Fixed a cross-site scripting (XSS) vulnerability in the `shadow` option of the
  `\enclose` command. The value of the option was written into the markup of the
  SVG overlay as raw attribute text, outside of any quoted attribute. A value
  containing spaces could therefore add attributes, including event handlers, to
  the `<svg>` element, and run script when the markup was inserted in the
  document. The issue affected `convertLatexToMarkup()`, the editor and the
  `<math-span>` / `<math-div>` static elements. No HTML in the input was needed,
  so input-side HTML sanitizers did not catch it. The value is now validated
  against a strict grammar (two or three CSS lengths and an optional color) and
  emitted inside the quoted `style` attribute. Invalid values are ignored. As a
  side effect, the `shadow` option, which never had any visible effect, now
  works. This is the same class of issue as GHSA-qwj6-q94f-8425 and
  GHSA-fm7p-gw32-828p.
- Fixed a cross-site scripting (XSS) vulnerability in the handling of
  `\htmlData` and `\href` values. A value consisting of a single quote character
  was treated as an already quoted value and emitted as an unterminated quote.
  The text of the following attributes then became part of the value, and a
  crafted input could turn it into an event handler attribute. Attribute values
  are now always escaped and quoted by the renderer. As part of this change, `&`
  is now escaped in attribute values, so a character reference such as `&copy;`
  in a URL is preserved literally.
- Fixed a cross-site scripting (XSS) vulnerability in the MathML output of the
  `\enclose` command. The notation names were written unescaped into the
  `notation` attribute of the `<menclose>` element. A crafted first argument
  could close the attribute and add elements, which ran script when the MathML
  was inserted in the document by the `<math-span>` / `<math-div>` elements or
  by `renderMathInElement()` (which generates MathML by default). Unknown
  notation names are now dropped and the names are escaped.
- The speakable text generated for accessibility by `renderMathInElement()` is
  now inserted as text, not as HTML. In SSML mode, the text content is now XML
  escaped.
- Hardened the handling of CSS values that originate from the LaTeX input.
  Colors that are not recognized by the color map, the border of `\bbox`, the
  border and background options of `\enclose` and the argument of `\fontfamily`
  are now validated against a strict grammar before being used in a `style`
  attribute. Previously, a `;` in these values could add arbitrary CSS
  declarations. Invalid values are ignored.

### Issues Resolved

- `\enclose{box}` now honors its border options instead of always rendering a
  `1px solid red` border.
- The `mathbackground` attribute of the MathML output of `\bbox` now contains
  the color instead of `[object Object]`.

## 0.111.0 _2026-09-30_

### Breaking Changes

- The `@cortex-js/compute-engine` package is no longer a dependency of MathLive.
  The Compute Engine was never bundled with MathLive; it was only used for its
  TypeScript types. If your application loads the Compute Engine (for example
  with `import "https://esm.run/@cortex-js/compute-engine"`), MathLive continues
  to pick it up from the global scope and `MathfieldElement.computeEngine` still
  works, but it is now typed as `any`. Applications that need the types should
  add the package to their own dependencies.
- The `mathfield.expression` getter and setter have been removed. Use
  `MathfieldElement.computeEngine.parse(mf.getValue())` to obtain a boxed
  expression, and `mf.setValue(expr.latex)` (or `mf.setValue(expr)`, which still
  accepts a MathJSON object) to set one.
- The `"math-json"` output format has been removed from `getValue()`. Use
  `MathfieldElement.computeEngine.parse(mf.getValue()).json` instead.
- The `convertMathJsonToLatex()` function has been removed. Use
  `MathfieldElement.computeEngine.box(json).latex` instead, or the `latex`
  property of a boxed expression from your own Compute Engine instance.
  `renderMathInElement()` still renders `<script type="math/json">` tags, and
  `<math-span>` and `<math-div>` still accept `format="math-json"`, when the
  Compute Engine is loaded in the global scope.
- The **Evaluate**, **Simplify** and **Solve** items have been removed from the
  default context menu.
- **#3081** **Accessibility** The `<math-field>` element now has the `group`
  role instead of `math`. The `math` role has presentational children, but a
  mathfield contains a focusable textbox and buttons, and axe reported
  `nested-interactive`. Code that finds a mathfield by its role, for example
  `getByRole('math')` in a test, must use `group`, or `textbox` for the
  focusable element. The `<math-field>` element also no longer has a default
  `aria-label` of "math input field": that default is now on the focusable
  textbox, and the element takes its name from its `aria-label`,
  `aria-labelledby`, `<label>` or `title`. (contributed by @rztaylor)

### Improvements

- **#3045** Improved the Japanese localization: corrected several translations
  and added the missing strings for the cut and paste tooltips. (contributed by
  @314systems)
- **#3046** The alphabetic keys of the virtual keyboard now vibrate when they
  are pressed, like the other keys, on devices that support vibration. Set
  `MathfieldElement.keypressVibration` to `false` to turn this off. (contributed
  by @IsaacOscar)
- **#3048** Added support for the `\genfrac` command from the `amsmath` package:
  `\genfrac{left-delim}{right-delim}{thickness}{mathstyle}{numerator}{denominator}`.
  An empty delimiter is a null delimiter. An empty thickness uses the default
  thickness, and a thickness of `0pt` gives no fraction bar. The mathstyle is
  empty (use the current mathstyle) or one of `0` (display), `1` (text), `2`
  (script) or `3` (scriptscript). For example, `\genfrac{(}{)}{0pt}{}{n}{k}` is
  the same as `\binom{n}{k}`.

### Resolved Issues

- **#2966** The keyboard navigation now visits the subscript before the
  superscript. After inserting `\int_{#?}^{#?}` or `\sum_{#?}^{#?}`, the lower
  bound is now selected first, and the **Tab** key moves from the lower bound to
  the upper bound. Previously the upper bound was selected first. This matches
  the order of the bounds in the MathJSON output. The change applies to all
  atoms with scripts: for example, in `x_i^2` the right arrow key now moves from
  `x` into the subscript `i` before the superscript `2`.
- **#2973** Fixed a `TypeError` ("this.mathfield is undefined") when a mathfield
  was focused after another mathfield had been removed from the DOM while it had
  the focus. This happened in Firefox and Safari, which do not blur an element
  when it is removed. (contributed by @dor-sr)
- **#3075** Fixed the copy of a multiline mathfield: the row separators (`\\`)
  were dropped, so the rows `a=b` and `c=d` were copied as `a=bc=d`.
  `mf.getValue(0, -1)` had the same problem and is also fixed. This regression
  was introduced in 0.108.0. (contributed by @ubarkai)
- **#3081** **Accessibility** The focusable element of a mathfield (the keyboard
  sink, `role="textbox"`) now has an accessible name. It is copied from the
  `<math-field>` element's `aria-labelledby`, `aria-label`, associated `<label>`
  or `title`, and defaults to "math input field". Previously the textbox had no
  name, or had only the spoken form of its content, and axe reported
  `aria-input-field-name`. (contributed by @rztaylor)
- **Accessibility** The `aria-readonly` state of a read-only mathfield is now
  set on the focusable element of the mathfield (the keyboard sink,
  `role="textbox"`) and no longer on the `<math-field>` element, whose `group`
  role does not support it. The state is now set when the `readonly` attribute
  or the `readOnly` property is used: previously it was set only by the
  `readonly` property, and it was not removed when the mathfield became editable
  again. A read-only mathfield with editable prompts is not reported as
  read-only. Chromium does not report `aria-readonly` for this element, because
  the element is `contenteditable`.
- When a mathfield is removed from the DOM while it has the focus, the `change`
  (if the value was modified), `blur` and `focusout` events are now dispatched
  in all browsers. Previously, they were dispatched only in Chromium, so an
  application that saved the value in a `change` or `blur` listener lost the
  last edit in Firefox and Safari. In Firefox and Safari the element is already
  detached when these events are dispatched: only the listeners attached to the
  mathfield itself receive them.
- The hidden MathML content of the `<math-span>` and `<math-div>` elements is
  now wrapped in a `<math>` element. Without it, the browser did not parse the
  content as MathML.
- A mathfield no longer takes the focus back when the focus moves to another
  element in the 60 ms after the mathfield received it. For example,
  `mf.focus()` followed at once by `textarea.focus()` left the focus in the
  mathfield, and keystrokes typed in a second mathfield right after the first
  one was focused were inserted in the first one.

## 0.110.0 _2026-06-08_

### Security Advisories

- **#3028** Fixed a cross-site scripting (XSS) vulnerability in the rendering of
  text-mode content. The body of `\text{}`, `\mbox{}` and similar commands
  accepts arbitrary characters, which were reflected **unescaped** into both the
  HTML markup (`convertLatexToMarkup()`, the editor, and the `<math-span>` /
  `<math-div>` static elements) and the MathML output
  (`convertLatexToMathMl()`). Input such as
  `\text{<img src=x onerror=alert(1)>}` could therefore execute arbitrary
  JavaScript when the output was inserted into the DOM. Text content and
  delimiters are now HTML-escaped in both output paths. Applications that render
  untrusted LaTeX should upgrade.

### Resolved Issues

- **#2949** Fixed the layout of fill-in-the-blank prompts that contain content.
  The prompt's outline box now correctly encloses and aligns with its content,
  including tall content such as fractions, with improved vertical alignment.
  This regression was introduced by the fix for **#2515**; note that **#2515**
  (placeholders inside accent commands such as `\vec{}` cannot be filled)
  remains unresolved and is tracked separately. (contributed by
  @Scienthousiaste)

- **#2963** Fixed font style (variant) changes being ignored for the first
  character of an expression (or block). Applying a font style such as Roman
  Upright to the first character now serializes correctly (e.g. `\mathrm{H}`
  instead of a bare `H`), matching what is displayed in the mathfield.
  (contributed by @psiservices-uwidmark)

- **#2964** Fixed duplicate atoms accumulating when `setValue()` is called
  repeatedly with incomplete LaTeX (such as `\sum_{`). Partially-formed atoms
  that contain no content are now included when collecting atoms in a range, so
  they are cleared on each sync instead of accumulating across update cycles.
  (contributed by @Meinzzzz)

- **#3030** Fixed TypeScript 6 compilation errors (TS2882) in the published type
  declarations. The generated `.d.ts` files no longer contain bare side-effect
  imports (such as `import '../core/modes'`) that referenced modules not
  included in the package, which TypeScript 6 flags by default via
  `noUncheckedSideEffectImports`.

### Improvements

- **#3032** `validateLatex()` now accepts an optional `options` argument with a
  `macros` dictionary, so custom macros are recognized during validation instead
  of being reported as unknown commands. (contributed by @Wigny)

- **#3009** The types for static math elements are now exported from the package
  entry point (`math-static-elements`), making them available to TypeScript
  consumers. (contributed by @tsuji-riya)

## 0.109.2 _2026-04-28_

### Resolved Issues

- **#2931** Fixed virtual keyboard recursion in sandboxed iframe mathfields. The
  message handling guard now checks the `source` window rather than only the
  top-level window, preventing the local mathfield from re-dispatching its own
  command messages and avoiding the resulting infinite loop. (contributed by
  @konbu310)

- Fixed duplicated safe area padding below the virtual keyboard. The
  `--_keyboard-height` calculation no longer adds `env(safe-area-inset-bottom)`
  on top of `--_padding-bottom`, which already includes it; this removes the
  doubled empty space that appeared below the keyboard on devices with bottom
  safe areas. (contributed by @Blibbo)

- Fixed a stacking issue in the color picker where the background of neighboring
  color swatches could paint over the border of the active swatch. The focused
  color now has an explicit `z-index` to keep it above its neighbors.
  (contributed by @Blibbo)

### Improvements

- Added Catalan (`ca`) localization. (contributed by @aaronFortuno)

## 0.109.1 _2026-04-01_

### Resolved Issues

- **#2974** Fixed empty/unresponsive mathfield after inserting a fraction
  following a parenthesized expression built via keyboard (e.g.
  `5 ) Home ( End /`). Also fixed a phantom duplicate caret that appeared after
  the same input sequence. (contributed by @zojize)

## 0.109.0 _2026-03-11_

### Resolved Issues

- **#2946** Fixed virtual keyboard toggle focus issues. Clicking the
  `virtual-keyboard-toggle` button now correctly focuses the mathfield and
  accepts virtual keyboard input. (contributed by @mgreminger)

- **#2956** Fixed incorrect inter-atom spacing before relation operators (e.g.
  `=`) when using accent commands like `\hat{x}`. (contributed by @repst)

- **#2957** Fixed a caret trap in LaTeX command mode after deleting a lone
  backslash. Empty `latexgroup` containers are now removed when delete
  operations remove the last LaTeX atom. (contributed by @repst)

- **#2958** Fixed smart-fence closing delimiter remaining in ghost styling after
  pressing Space. The closing delimiter is now properly committed and rendered
  normally. (contributed by @repst)

- Fixed the caret getting trapped inside a LaTeX command group when navigating
  with arrow keys. Pressing left or right arrow to move past the boundary of a
  `\command` now correctly accepts the command and exits LaTeX mode.

### Improvements

- **#2935** Fixed Korean localization translation errors. (contributed by
  @onu032001)

- **#2938** Removed debug `console.log` from `PromptAtom`. (contributed by
  @remiangot)

- **#2726** Updated Italian localization with improved translations and
  capitalization normalization. (contributed by @GGilli)

## 0.108.3 _2026-02-11_

### Resolved Issues

- **#2906** Fixed a runtime error
  (`undefined is not an object (evaluating 'this.ariaLiveText.textContent=""')`)
  that occurred when the mathfield element could not be fully initialized (e.g.
  in Vue runtime-only builds) or after the mathfield was disposed.

## 0.108.2 _2025-11-13_

### Resolved Issues

- **#2899** Typing an inline shortcut immediately after inserting a structure
  (e.g. `sin/cos`) now expands the shortcut correctly and keeps the caret in the
  numerator placeholder. The inline shortcut buffer is flushed in place, so the
  first character typed in a fresh placeholder is tracked again, and genfrac
  insertion prioritizes the numerator placeholder before falling back to the
  denominator. This fixes both the missing `\cos` expansion and the regression
  where the denominator was erroneously selected after `/`.

## 0.108.1 _2025-11-11_

### New Features

- **Responsive toggle button layout**: The virtual keyboard toggle and menu
  button now automatically switch from horizontal (side-by-side) to vertical
  (stacked) layout when the mathfield height is 100px or greater. This happens
  dynamically as you add content to the mathfield.

### Resolved Issues

- Fixed virtual keyboard toggle requiring triple-click to activate.
- **#2892** Fixed vertical alignment issues when using `\colorbox` with
  expressions that have both subscripts and superscripts. Previously, applying a
  background color to an expression like `N_{k}^{2019}` would cause the
  subscripts and superscripts to be misaligned or shift upward. Colorboxes now
  render correctly with proper baseline alignment regardless of whether the
  content has only a subscript, only a superscript, or both.

## 0.108.0 _2025-11-09_

### New Features

- Virtual keyboard keycaps now expose stable automation hooks. Each keycap
  includes an `aria-label` and `data-keycap-value` alongside its serialized
  command, allowing assistive tech and automated tests to target keys by their
  semantic value instead of brittle glyph text. Playwright e2e tests were
  updated to drive the keyboard using these attributes.
- Added `<math-span>` and `<math-div>` web components for lightweight static
  rendering of mathematical expressions. These components provide an alternative
  to `renderMathInDocument()` with a simpler API and support for inline
  (`<math-span>`) and block-level (`<math-div>`) formulas. They support LaTeX,
  AsciiMath, and MathJSON input formats, and offer a `render()` method for
  manual re-rendering.
  - **Performance optimizations**: Lazy font loading (fonts load once globally),
    Intersection Observer for deferred rendering (formulas render only when
    visible)
  - **Accessibility enhancements**: Auto-generated ARIA labels with speakable
    text, MathML fallback for screen readers, keyboard navigation support when
    focusable (Space/Enter to speak formula), automatic `role="img"` attribute
- **#2732** Pressing the Space key in LaTeX mode now completes the LaTeX command
  and exits LaTeX mode, similar to pressing Enter. Previously, users typing
  LaTeX commands like `\alpha` would remain in LaTeX mode until pressing Enter,
  and incomplete commands would be lost when dismissing dialogs. Now pressing
  Space after a valid LaTeX command completes it and returns to math mode,
  making LaTeX input more intuitive and preventing data loss. Additionally, when
  typing LaTeX commands with mandatory arguments (like `\frac{1}{2}`), the
  command now auto-completes and exits LaTeX mode when the closing brace of the
  last mandatory argument is typed. The implementation uses the command registry
  to determine the exact number of mandatory arguments, ensuring correct
  behavior for all commands including those with nested arguments.
- **#2786** Fixed scientific notation handling when creating fractions. When
  typing scientific notation like `5e-2` or `3.14×10^{-2}` and then pressing `/`
  to create a fraction, the entire expression now stays together in the
  numerator instead of being split apart. Previously, only part of the number
  would be included (e.g., just `2` from `5e-2`), breaking the scientific
  notation. The fix recognizes both e-notation (`5e-2`, `3.14e+10`) and ×10^
  notation (`3.14×10^{-2}`, `5×10^3`) as atomic units.
- **Scientific notation template auto-formatting**. When typing scientific
  notation in e-notation format (e.g., `3.14e2`, `5E-3`, `1.23e+10`), MathLive
  now automatically formats it using a customizable template. The formatting is
  triggered either when typing a non-digit character after the notation or after
  a brief pause in typing (controlled by `inlineShortcutTimeout`). The template
  is configured via the `scientificNotationTemplate` property (default:
  `#1\times10^{#2}`) where `#1` is replaced with the significand and `#2` with
  the exponent. For example, typing `3.14e2` followed by a space will
  automatically format to `3.14×10²`. The feature respects the
  `decimalSeparator` setting for internationalization.

### Resolved Issues

- Fixed click positioning in multiline environments. When clicking in a
  multiline environment (such as `\displaylines`, `gather`, `align`, etc.), the
  caret is now correctly positioned on the line that is closest to the click
  point vertically, rather than selecting atoms from other lines based on
  overall Euclidean distance. For example, when clicking horizontally below an
  atom on line 1 but vertically at the level of line 2, the caret will now be
  positioned on line 2 instead of incorrectly jumping to line 1. This fix
  ensures that clicking in multiline content respects the visual line structure,
  making editing more intuitive and predictable.
- Fixed MathML serialization for multiline mathfields. Previously, serializing
  multiline mathfields (such as `\displaylines{\\ }`) to MathML would result in
  invalid MathML with syntax errors and console warnings. The fix corrects a
  syntax error in array delimiter serialization and properly handles line break
  (`\\`) atoms in multiline environments by skipping them (since line breaks are
  represented by the `<mtr>` table structure in MathML, not by explicit line
  break atoms).
- **#2146** Fixed nested subscript and superscript creation when using physical
  keyboard shortcuts (`Shift+-`, `Ctrl+-`). Previously, typing `a_b_` would
  highlight `b` and reuse the outer subscript instead of creating a subscript of
  `b`, and typing `a^b_` inside the exponent would unexpectedly attach the new
  subscript to `a`. Script commands now attach to the atom that currently has
  focus, so nested scripts work regardless of whether they are triggered by
  synthetic text insertion or by real key combos.
- **#2343** Fixed clipboard API errors when MathLive is used in sandboxed
  iframes. Previously, when pasting content in a mathfield embedded in a
  sandboxed iframe without `allow="clipboard-read; clipboard-write"`
  permissions, unhandled promise rejections would appear in the console
  ("Permissions policy violation: The Clipboard API has been blocked"). The
  paste operation now gracefully handles clipboard API errors with appropriate
  user feedback.
- **#2364** Fixed `--keycap-height` CSS custom property not working in sandboxed
  iframes. Previously, setting `--keycap-height` to custom values (e.g., 15px)
  had no effect because responsive breakpoint queries were using `max()`
  functions that enforced minimum height values. The custom property now
  properly accepts any user-defined value while maintaining sensible defaults
  (60px, 52px, 42px) when no custom value is provided.
- **#2391** Fixed spacing for `\class`, `\cssId`, `\htmlId`, `\htmlData`,
  `\htmlStyle`, and `\href` commands. These commands now properly respect
  mathematical spacing rules, matching the behavior of similar commands like
  `\textcolor`. Previously, expressions like `1=\class{test}{1}` would not have
  proper spacing before the wrapped element, while `1=\textcolor{red}{1}` would.
  The commands now create atoms with the correct type (`mord`) and use deferred
  argument parsing to ensure proper inter-atom spacing.
- **#2419** Fixed parsing of dollar-delimited math expressions when using
  `insert()` in text mode. Previously, when inserting strings like
  `"La fonction $f$ est croissante"` into a mathfield with `defaultMode="text"`,
  the dollar signs and their content were being escaped, preventing proper math
  mode switching. The text mode editor now correctly preserves math regions
  delimited by `$...$` or `$$...$$` while only escaping special characters in
  text regions, allowing mixed text and inline math expressions to be inserted
  correctly.
- **#2444** Font style menu items (roman, italic) are now always visible and
  properly toggleable. Previously, these items only appeared when text was
  selected, and toggling them when positioned after styled text would not work
  on the first click. The toggle logic now correctly checks against the computed
  insert style (including inherited styles from adjacent atoms) rather than just
  the explicit default style, allowing users to easily toggle off font styles
  like `\mathrm{}` (roman/upright).
- **#2447** When deleting content in a subscript or superscript of operators
  like `\lim`, the cursor would become trapped in the empty branch. Now, when
  all content in a subscript/superscript is deleted and the delete key is
  pressed again, the empty branch is removed and the cursor properly navigates
  out, while keeping the operator itself intact.
- **#2476** Readonly expressions can no longer be modified using the virtual
  keyboard. Previously, when a mathfield was readonly or when the selection was
  within a readonly portion (such as outside a prompt/placeholder in a
  fill-in-the-blank scenario), typing on the virtual keyboard would incorrectly
  replace or modify the readonly content. The virtual keyboard now respects
  readonly protection, matching the behavior of the physical keyboard by playing
  a "plonk" sound and rejecting the input.
- **#2480** Fixed selection behavior within `\mathtip` and `\texttip` commands.
  Previously, it was only possible to select the entire content of a mathtip at
  once (e.g., all of `x+1` in `\mathtip{x+1}{test}`), even though navigation
  with arrow keys worked correctly. Now partial selection within tooltip content
  is properly supported, allowing users to select individual characters or
  subexpressions. Additionally, the tooltip styling has been corrected to
  properly display the background color, border, and shadow on hover.
- **#2512** Fixed excessive blank space appearing above inline `array`
  environments. The vertical alignment of arrays has been adjusted to align the
  first row's baseline with surrounding text rather than centering the entire
  array around the math axis, which was causing unwanted spacing above inline
  arrays with column separators like
  `\begin{array}{l|l} a & b\\ c & d\end{array}`.
- **#2515** Fixed placeholders inside accent commands (`\vec{}`, `\bar{}`,
  `\hat{}`, etc.) not being clickable. When clicking on a placeholder wrapped in
  an accent command, the cursor now correctly positions inside the placeholder
  instead of selecting the entire accent atom.
- **#2521** Fixed the `/` shortcut misplacing subscripts when converting a
  selection into a fraction. Previously, selecting a symbol with an attached
  subscript, e.g. `d_0`, and pressing `/` would move only the base `d` into the
  numerator and leave the orphaned `_0` attached to the denominator placeholder.
  Selection normalization now automatically expands to include the associated
  `subsup` atom so the scripted symbol stays intact inside the resulting
  fraction.
- **#2558** Fixed cursor jumping to the beginning when entering a left
  parenthesis before a previously entered right parenthesis. When typing a
  closing bracket first (e.g., `1+2+3)`), then moving the cursor back and typing
  an opening bracket `(`, the smart fence feature would correctly create
  `\left(2+3\right)` but would incorrectly position the cursor at the start of
  the expression instead of after the opening parenthesis. The cursor now
  properly stays positioned inside the newly created fence, right after the left
  delimiter.
- **#2547** Fixed rendering of `\colorbox` in fractions where the colored
  background would obscure the fraction bar. The background is now rendered
  behind the content using a CSS pseudo-element with `z-index: -1`, preventing
  it from painting over adjacent elements like fraction bars. This issue
  occurred specifically with double-braced content like
  `\frac{{\colorbox{red}{344}}}{3}`.
- **#2570** Fixed `\bf`, `\it`, and related text formatting commands not
  accepting braced arguments. Previously, commands like `\bf{425}` would fail to
  parse because the parser didn't handle braced arguments for `{:rest*}`
  deferred parameters. Additionally, the rendering system wasn't properly
  combining `fontFamily` with `fontSeries`/`fontShape` properties, causing
  `\bf{425}` to render in regular weight instead of bold. The parser now
  correctly handles braced arguments, and the `getFont()` method builds compound
  variant keys (e.g., 'roman-bold') by combining these style properties.
- **#2572** Fixed typing special characters in placeholders. When typing
  characters with keybindings (like backslash, parentheses, brackets) in a
  selected placeholder, the characters would disappear or trigger unwanted
  behaviors. The placeholder is now deleted before keystroke processing,
  allowing all keybindings and character handling to work correctly.
- **#2579** Fixed multiple mathfields showing blinking cursors simultaneously
  when `focus()` is called rapidly on multiple mathfields. This occurred because
  Chromium browsers don't fire blur events reliably during rapid focus changes,
  causing multiple mathfields to remain in a focused state. The fix implements
  global focus tracking to ensure only one mathfield can be focused at a time,
  explicitly blurring any previously focused mathfield when a new one gains
  focus. This handles browser blur event quirks while maintaining backward
  compatibility with all existing focus/blur behavior.
- **#2619** Fixed placeholders in multi-row array environments (like
  `\displaylines`) not being focusable with pointer clicks. The hit-testing
  logic now properly determines which row was clicked before searching for
  atoms, ensuring placeholders in different rows can be correctly selected.
  Additionally, fixed prompt hit testing to include the full visual area
  (including padding) and corrected cursor positioning to place the cursor
  inside the prompt body rather than selecting around it.
- **#2665** Clicking on a mathfield now only fires focus events once, instead of
  generating duplicate focus/blur/focusin/focusout events.
- **#2668** Fixed right-click context menu causing MathField to lose focus when
  clicking on formatted text. Previously, right-clicking on equation text would
  blur the field, potentially causing incorrect rendering when selecting menu
  options like color changes. The context menu event is now prevented before
  showing the menu, ensuring focus is maintained regardless of where the
  right-click occurs.
- **#2685** Fixed physical keyboard not working after programmatic focus with
  manual virtual keyboard policy. When calling `mf.focus()` programmatically at
  page load with `mathVirtualKeyboardPolicy: "manual"`, the physical keyboard
  would stop working. This was caused by a double `onFocus()` invocation that
  set up event capture listeners at the wrong time. The fix prevents the second
  `onFocus()` call when focus is initiated programmatically, ensuring keyboard
  events are properly routed.
- **#2686** When deleting a range that includes special mathematical atoms like
  `\sqrt`, `\frac`, or `\enclose`, the special atom structure is now properly
  removed or cleaned up. Previously, deleting content would leave behind empty
  special atom structures. Now, if a special atom becomes empty after deletion,
  it is removed entirely. Additionally, when a deletion crosses the boundary of
  a special atom (e.g., selecting content both outside and inside a square
  root), any remaining content inside the special atom is hoisted out, and the
  special atom structure is removed.
- **#2698** Dispatched virtual keyboard events now include the standard `origin`
  property when `mathVirtualKeyboardPolicy = "sandboxed"`. Previously, when
  MathLive operated within an iframe in sandboxed mode, the MessageEvent objects
  dispatched via `window.dispatchEvent()` were missing this property, causing
  validation errors in environments that check for the origin domain.
- **#2714** Disabled mathfields no longer receive focus or accept keyboard
  input. Previously, clicking on or calling `.focus()` on a disabled mathfield
  would trigger focus events and allow keyboard input like `{` and `/` to modify
  the content, despite the documented behavior that disabled mathfields should
  not be focusable. Disabled mathfields are now properly non-focusable,
  preventing all focus events and keyboard input.
- **#2728** Fixed missing spacer elements when using the `\class` command.
  Previously, expressions like `x+\class{highlight}{y}+1` would not have proper
  spacing before the styled content, causing the spacer element between the `+`
  operator and the wrapped content to be missing. The `\class` command now uses
  `boxType: 'lift'` to properly expose its contents to the inter-box spacing
  algorithm, matching the behavior of similar styling commands like `\emph`.
- **#2733** Fixed inline shortcut buffer persistence after deleting all content.
  When typing characters that triggered an inline shortcut (e.g., "xx" →
  "\times"), then deleting all content with Backspace, and typing again, the
  stale shortcut buffer would incorrectly trigger shortcuts on new input. The
  inline shortcut buffer is now properly flushed when the mathfield becomes
  empty after a deletion operation.
- **#2739** Fixed a crash when pressing Backspace on an empty `\displaylines`
  environment. The error "Cannot read properties of undefined (reading
  'length')" would occur when creating a multiline display (Cmd+Enter), deleting
  all content, and pressing Backspace again. The row deletion logic now properly
  handles empty cells and missing rows.
- **#2754** Setting the `placeholder` property programmatically now works
  correctly. Previously, `mathfield.placeholder = "text"` would not update the
  placeholder. The property now follows the same pattern as all other properties
  for consistent behavior.
- **#2767** When calling `getValue()` on a mathfield in multiline mode with a
  range that is only within a single line, the returned value is no longer
  unnecessarily wrapped in a `\displaylines{}` command. The wrapper is now only
  added when the content actually spans multiple lines.
- **#2770** Fixed cursor positioning on first click in complex formulas.
  Previously, clicking to position the cursor in formulas with many nested
  elements (fractions, subscripts, superscripts) would fail until keyboard
  navigation was used first. The atom bounds cache is now properly maintained
  across interactions, ensuring accurate cursor positioning from the first
  click.
- **#2771** The `<math-field>` element now properly shrinks back to its original
  size after deleting large multi-line formulas (e.g., `\begin{align}`
  environments). Previously, when clearing content from a multi-row structure,
  the empty rows would be preserved, causing the field to remain at the expanded
  height. Now, when all content is deleted, the structure is reset to a single
  empty row while preserving the environment type.
- **#2784** The `\hat{}` accent is now properly centered over uppercase letters.
  Previously, the accent would appear shifted rather than centered when applied
  to uppercase characters, while it worked correctly with lowercase letters. The
  centering algorithm now accounts for the width difference between the base
  character and the accent to ensure proper positioning for all characters.
- **#2799** When selecting content inside mathematical structures (square roots,
  brackets, etc.) using the mouse and then inserting a fraction, the selected
  content no longer disappears. The selection is now properly used as the
  numerator of the fraction.
- **#2816** Programmatic calls to `.focus()` now correctly trigger `focusin`
  events.
- **#2818** The `\mathrm` command and other upright variants (`\mathsf`,
  `\mathtt`) are now correctly preserved when exporting to the `latex-expanded`
  format. Previously, these commands were being stripped from the output,
  causing `\mathrm{d}` to be serialized as just `d`.
- **#2832**, **#2727** Fixed rendering of `\cancel`, `\bcancel`, `\xcancel`, and
  other SVG-based enclosure notations (diagonal strikes, horizontal/vertical
  strikes, etc.). In v0.106.0+, these notations became completely invisible due
  to SVG elements having 0 width in their viewBox. Additionally, when visible,
  the positioning of strike lines was incorrect, particularly for complex
  expressions and fractions. The fix restores proper width calculations and
  implements symmetric padding for notation boxes, using em-based coordinates
  with small margins for accurate line positioning. Strike lines now properly
  cover content from corner to corner without extending too far or appearing
  offset.
- **#2847** Fixed scroll behavior in fixed-height mathfield containers. When
  navigating with arrow keys or Tab/Shift+Tab to move between placeholders, the
  container now properly scrolls to keep the cursor or selection visible.
  Previously, selecting placeholders would cause the scroll to jump to the top,
  and navigating upward wouldn't scroll when the cursor was on the first line.
  The fix also adds padding (20px) so scrolling happens before the cursor
  reaches the very edge of the viewport, and ensures full selections are visible
  rather than just showing 1 pixel.
- **#2849** For compatibility with KaTeX, do not wrap the argument of delimiter
  commands.
- **#2851** Fixed multiline row merging when deleting across multiple lines.
  Previously, when a selection spanned multiple rows in a multiline environment
  (like `\displaylines`) and was deleted, the remaining content would stay on
  separate lines instead of merging. Now, when deleting across rows, the
  remaining fragments are properly merged into a single line.
- **#2859** When using `mathVirtualKeyboardPolicy="manual"`, controlling the
  virtual keyboard via `focusin`/`focusout` event listeners now works correctly.
  The keyboard no longer closes immediately after opening.
- **#2867** In some cases, applying a superscript or subscript to a command with
  an argument (for example `\mathbb{R}`) would incorrectly include the argument
  in the superscript or subscript.
- **#2884** The command to add/remove columns and rows when in a `cases`
  environment are now enabled.
- **#2889** Custom attributes would not be propagated to the generated markup.
- Fixed double-click selection of styled text. Previously, double-clicking on
  styled content like `\mathrm{xyz}` would incorrectly select adjacent unstyled
  text instead of the styled content itself. The selection boundary logic now
  properly checks the next atom's style before advancing, preventing off-by-one
  errors when determining style boundaries.
- **#2892** Fixed superscripts and subscripts shifting upward when inside a
  `\colorbox` command. Elements with background colors now receive proper
  vertical alignment (`vertical-align: -depth`) to prevent positioning issues
  with content of different heights. The fix also ensures background colors use
  the correct color palette (background colors instead of foreground colors) and
  maintains editability via the background color menu. Selection highlighting no
  longer causes subscripts to shift, as vertical alignment is only applied to
  intentional background colors, not selection highlights.
- Fix empty-line selection highlighting in multiline mathfields

## 0.107.1 _2025-09-30_

### Resolved Issues

- **#2817** Calling `setPromptValue()` no longer changes the focus to the
  mathfield.
- **#2805** On mobile, show the math virtual keyboard when using prompts
- Custom macros are now read when using speakable text to speech.
- **#2824** Using TypeScript would trigger a compile error about
  `Cannot find module '../editor/keyboard-layout'`

## 0.107.0 _2025-08-17_

### New Features

- Added `mountMathVirtualKeyboard()` to control in which browsing context the
  math virtual keyboard is mounted.

### Resolved Issues

- **#2800**: New line on matrix causes duplicated input

## 0.106.0 _2025-07-11_

### New Features

- Export to **typst** format. Use `mf.getValue("typst")` to get the value of the
  mathfield in typst format.
- **#2731** The keybinding `alt+shift+V` now inserts a n<sup>th</sup> root. The
  existing `alt+V` keybinding continues to insert a square root.

### Resolved Issues

- The commands `\iff`, `\Coloneqq` and `\hArr` did not render correctly.
- Improved rendering in dark mode.
- **#2727** Improved rendering of annotations.

## 0.105.3 _2025-05-14_

### Resolved Issues

- Using the kebab version of commands (for example `"select-all"` instead of
  `"SelectAll"`) would incorrectly result in a runtime error.

- Using a padding with an `\enclose` command would not render the padding
  correctly. To specify some padding, use
  `\enclose{updiagonalstrike downdiagonalstrike}[padding="10px", 6px solid rgba(205, 0, 11, .4)]{42}`.

## 0.105.1 _2025-04-18_

### Resolved Issues

- **#2526** In the virtual keyboard, the keycap text over CSS variables was not
  displayed correctly.
- **#2567** Avoid potential race condition when changing the focus of the
  mathfield.
- **#2638**, **#2479** Fragments that were styled with some color were not
  rendered correctly when the mathfield was not focused.
- **#2669** If a page had multiple mathfields, when using the suggestion
  popover, the suggestion popover would be inserted in the wrong mathfield.
- **#2584** In some cases, a menu item could get inadvertently selected when
  when brining up the menu.
- **#2673** When using the CJS version of the library, the height of the virtual
  keyboard was not correctly calculated.
- **#2666** In some cases, the state of the Undo/Redo buttons could get out of
  sync with the state of the mathfield.
- **#2667** The edit toolbar was not displayed in the alphabetic keyboard
  layout.

### Improvements

- Accessibility: Improved support for the high-contrast mode.
- There is a new CSS variable to control the z-index of the suggestion popover:
  `--suggestion-zindex`. This allows the suggestion popover to be displayed
  above other elements on the page.
- Added support for the `\strut` and `\mathstrut` commands. These commands are
  used to insert a strut, which is an invisible element that takes up space in
  the math expression. This is useful for aligning expressions or for creating
  space between elements.
- **#2662** When the command popover is displayed, pressing the **Return** key
  will insert the command in the mathfield and close the popover.
- **#2658** Improved localization for Italian.
- **#2671** When inserting a command with an argument with the suggestion
  popover, position the cursor inside the argument.

## 0.105.0 _2025-03-27_

### Breaking Changes

In order to support alternate CDNs, in particular `jsdelivr`, the file layout of
the **npm** package has changed. The files that were previously in the `./dist/`
directory are now in the root of the package. This should not affect most users,
but if you are importing the library or auxiliary files from the `dist`
directory, you will need to update your paths.

To use `jsdelivr`, use:

```js
import { MathfieldElement } from "https://esm.run/mathlive";
```

or:

```html
<script defer src="https://cdn.jsdelivr.net/npm/mathlive"></script>
```

### Issues Resolved

- **#2647**, **#2634**, **#2562** Some accents (`\hat{}`, `\vec{}`) where not
  rendered correctly in some cases.

- **#2635** In Chrome (and Firefox), clicking on the padding area of the
  mathfield would not result in the focus getting into a zombie state and
  keyboard event no longer being dispatched.

## 0.104.2 _2025-03-23_

### Issues Resolved

- **#2588** With Chrome 133+ input with the physical keyboard was disabled after
  showing the virtual keyboard.

## 0.104.1 _2025-03-18_

### Improvements

- Improved support for the `jsdelivr` CDN. To use it, use:

```js
import { MathfieldElement } from "https://esm.run/mathlive";
```

### Issues Resolved

- **#2628** Attempting to delete an empty line in a multiline environment would
  not delete the line.
- **#2585** In some cases, the arguments of a macro were not serialized
  correctly. This could happen when using a macro in conjunction with a inline
  shortcut.
- **#2586** The `\pdiff{}{}` command was not properly serialized to LaTeX.

## 0.104.0 _2025-02-08_

### Security Advisories

As a reminder, if you are handling untrusted input, you should consider using
the `MathfieldElement.createHTML()` method to sanitize content. The
`createHTML()` method follows the recommendations from the
[Trusted Type](https://www.w3.org/TR/trusted-types/) specification.

For example, using the DOMPurify library (there are other HTML sanitizers
available):

```html
<script type="text/javascript" src="https://cdnjs.cloudflare.com/ajax/libs/dompurify/3.2.3/purify.min.js"></script>
```

```js
MathfieldElement.createHTML = (html) => DOMPurify.sanitize(html);
```

- [**security advisory**](https://github.com/advisories/GHSA-qwj6-q94f-8425)
  Untrusted input could be used to inject arbitrary HTML or JavaScript code in a
  page using a mathfield or math content rendered by the library, if the content
  included an `\htmlData{}` command with maliciously crafted input and no DOM
  sanitizer was used.

  The content of the `\htmlData{}` command is now sanitized and the 🚫 emoji is
  displayed instead in the mathfield if the content is unsafe. When using
  `convertLatexToMarkup()`, an exception is thrown.

- The `\href{}{}` command now only allows URLs with the `http` or `https`
  protocol.

### Issues Resolved

- Generate only standard trigonometric functions, i.e. those available in the
  `amsmath` package. Use `\operatorname{}` for the others. The standard commands
  are:
  - `\arccos`
  - `\arcsin`
  - `\arctan`
  - `\arg`
  - `\cos`
  - `\cosh`
  - `\cot`
  - `\coth`
  - `\csc`
  - `\sec`
  - `\sin`
  - `\sinh`
  - `\tan`
  - `\tanh`

- Added support for `\dddot` and `\ddddot` commands.

- **#2573** The `\operatorname{}` command when round-tripped would incldue an
  extraneous `\mathrm{}` command.

- **#2132**, **#2548** Improved handling of multi-line mathfields. To use a
  multi-line mathfield, include a multi-line environment:
  - `\displaylines{}`: single column of left-aligned equations
  - `gather`: single column of centered equations
  - `multline`: centered equations with the first line aligned left and the last
    line aligned to the right
  - `align`: two columns, the first column right-aligned, the second column
    left-aligned; used for one equation per line
  - `split`: two columns of equations, the first column right-aligned, the
    second column left-aligned; used for a single equation split over multiple
    lines

For example:

```html
<math-field>\displaylines{x=1 \\y = 2}</math-field>
```

```html
<math-field>\begin{align}
  f(0) &= 1 \\
  f(x + 1) &= f(x-1) + f(x)
\end{align}
</math-field>
```

- When in a multi-line environment, the **Return** key will move to the next
  line. The **Backspace** key will delete the current line if the cursor is at
  the beginning of the line. Note that no placeholder is inserted on a new line:
  the line is simply blank.

- The **Add Row Before**, **Add Row After**, **Add Column Before**, **Add Column
  After**, **Delete Row** and **Delete Columns** commands are available in the
  context menu when the cursor is inside a matrix. They are not available in
  multi-line environments.

- **#2574** The commands `\coloneq`, `\Coloneq`, `\Coloneqq`, `\eqcolon` and
  `\Eqcolon` were mapped to incorrect symbols (some of them used obsolete
  definitions of those commands from the mathtools package that changed in the
  Summer of 2022). They are now correctly mapped to the corresponding symbols.

- **#2576** The command `\perp` was mapped to the wrong symbol (U+22A5). It is
  now mapped to the correct symbol (U+27C2)

- Improved ASCIIMath serialization.

## 0.103.0 _2024-12-10_

### Issues Resolved

- **#2530** The AsciiMath `1/2` is now parsed as `\frac{1}{2}`
- The `\displaylines` command is now correctly parsed as a command with an
  argument, not as a group command.

## 0.102.0 _2024-11-29_

### Issues Resolved

- **#2550** The subpath exports in the main package.json have been updated to
  comply with Node.js's subpath patterns, which utilize "direct static matching
  and replacement.

### Improvements

- **#2554** **Option for sticky virtual keyboard variant panel**

  When long pressing a key on the virtual keyboard, a variant panel is displayed
  that offers alternatives (variants) for that key. The panel is only displayed
  while your finger is pressing the key (like a smartphone keyboard). This new
  options allows the variant panel to remain displayed even if you lift your
  finger from the screen.

  Add the `stickyVariantPanel` property to a virtual keyboard keycap definition
  to make the variant panel sticky.

  See `./examples/sticky-variant-panel/` for an example.

## 0.101.2 _2024-11-15_

### Issues Resolved

- Correctly display the caret following a `\mathop{}` command.
- **#2540** When using `renderMathInElement()` some white space was occasionally
  incorrectly removed.
- **#2545** (?) Use `\rightarrow` instead of `\rarr` in the virtual keyboard.
- **#2543** The `MathfieldElement.fractionNavigationOrder` was not respected
  when navigating in a fraction with the arrow keys.
- **#2251** Fixed the serialization of `\displaylines{}`

## 0.101.1 _2024-10-15_

### Issues Resolved

- **#2533** When using the virtual keyboard to insert a character with a
  blackboard style followed by a non-alphabetic symbol without a blackboard
  style, the second symbol would incorrectly be serialized with a blackboard
  style.
- In some cases, the `placeholder` attribute would not be displayed when the
  mathfield was empty.
- When using static math, the font-familly for text content was not correctly
  inherited from the parent element.
- In some cases, the inherent style of a macro could get overriden. For example
  typing the "RR" inline shortcut resulted in an unstyled R instead of the
  expected blackboard R.

## 0.101.0 _2024-07-17_

### Breaking Changes

- The properties `mathVirtualKeyboard.actionKeycap`,
  `mathVirtualKeyboard.shiftKeycap`, `mathVirtualKeyboard.backspaceKeycap`, and
  `mathVirtualKeyboard.tabKeycap` have been removed. Use the more general
  `mathVirtualKeyboard.setKeycap()` method to customize these keycaps, that is
  `mathVirtualKeyboard.setKeycap('[action]', {...})` etc...

### Improvements and New Features

- Macros can now be specified with `renderMathInElement()` and
  `renderMathInDocument()` using the `macros` option. For example:

  ```js
  renderMathInElement(element, {macros: {RR: '\\mathbb{R}'}})
  ```

- Performance improvements for pages with many mathfields. The initial rendering
  can be up to 2x as fast.
- Some keycaps in the virtual keyboard can be customized without having to
  define an entire virtual keyboard layout.

  The `mathVirtualKeyboard.getKeycap()` give access to the definition of special
  keycaps and `mathVirtualKeyboard.setKeycap()` can be used to change that
  definition.

  The keycaps are one of these special shortcuts:
  - `[left]`, `[right]`, `[up]`, `[down]`, `[return]`, `[action]`,
  - `[space]`, `[tab]`, `[backspace]`, `[shift]`,
  - `[undo]`, `[redo]`, `[foreground-color]`, `[background-color]`,
  - `[hide-keyboard]`,
  - `[.]`, `[,]`,
  - `[0]`, `[1]`, `[2]`, `[3]`, `[4]`,
  - `[5]`, `[6]`, `[7]`, `[8]`, `[9]`,
  - `[+]`, `[-]`, `[*]`, `[/]`, `[^]`, `[_]`, `[=]`, `[.]`,
  - `[(]`, `[)]`

  For example, to change the LaTeX inserted when the multiplication key is
  pressed use:

  ```js
  mathVirtualKeyboard.setKeycap('[*]', {latex: '\\times'});
  ```

### Issues Resolved

- **#2455** Serialization to ASCII Math of brackets and braces is now correct.
- When using Chrome in some locale (such as `es-419`), the context menu would
  not be displayed.
- When the `MathfieldElement.isFunction` handler is updated, re-render all the
  mathfields on the page to take it into account.
- **#2415** A content change event is now dispatched when the value of the
  mathfield is changed as a result of switch from LaTeX mode to math mode by
  changing the selection.
- Dispatch a `contextmenu` event any time the context menu is about to be
  displayed. This allows the event to be canceled.
- **#2413** When setting the `alphabeticLayout`, the current keyboard would not
  be updated in some cases.
- **#2412** The serialization of some expressions to LaTeX could result in some
  spaces being omitted. For example, `\lnot p` would serialize as `\lnotp`.
- **#2403** The virtual keyboard Keycap Variants panel was positioned
  incorrectly when the page used a RTL layout direction.
- In the virtual keyboard, the background of the variant panel was sometimes
  displayed transparently.
- **#2402** Characters inserted after a `\mathbb{}` command were not styled
  correctly.
- The `math-virtual-keyboard-command` event was not dispatched when a mathfield
  was focused and a keycap was pressed.
- There are now CSS selectors to customize the size of glyphs in the virtual
  keyboard (shift, enter, etc...):
  - `--keycap-glyph-size`
  - `--keycap-glyph-size-lg`
  - `--keycap-glyph-size-xl`
- **#2397** When a `beforeinput` event was canceled, the text would still be
  inserted when using the physical keyboard.
- **#2398** When a placeholder was the only element in a group, i.e.
  `{\placeholder{}}`, the placeholder was not automatically selected.

## 0.100.0 _2024-06-12_

### Issues Resolved

- **#2396** Pressing the arrow keys in the virtual keyboard would not move the
  selection in the mathfield and display a runtime error in the console.
- **#2392** Pressing the backspace key after typing several digits would delete
  all the digits.

- **#2395** Added a `dispatchEvent` command which can be attached to a custom
  keycap.

  Its first argument is the name of the dispatched event, and the second
  argument is an object with the `detail` property, which is the data associated
  with the event.

  ```ts
    {
      label: "✨",
      command: "dispatchEvent('customEvent', {detail: 'some data'})"
    }
  ```

  To handle the event, add an event listener to the mathfield element:

  ```js
  mf.addEventListener('customEvent', (ev) => {
    console.log(ev.detail);
  });
  ```

## 0.99.0 _2024-06-10_

### Breaking Changes

- The `mf.offsetFromPoint()` method has been renamed `mf.getOffsetFromPoint()`

- The `mf.setCaretPoint()` method has been replaced with
  `mf.position = mf.getOffsetFromPoint()`

- The `mf.scriptDepth()` and `mf.hitboxFromOffset()` methodds have been replaced
  with `mf.getElementInfo()`.

  The `getElementInfo()` method provides more information including any id that
  may have been applied with `\htmlId{}`.

  It is useful from within a `click` handler to get more information about the
  element that was clicked, e.g.

  ```js
    mf.getElementInfo(mf.getOffsetFromPoint(ev.clientX, ev.clientY))
  ```

  The info returned is an object with the following properties:

  ```ts
  export type ElementInfo = {
    /** The depth in the expression tree. 0 for top-level elements */
    depth?: number;

    /** The bounding box of the element */
    bounds?: DOMRect;

    /** id associated with this element or its ancestor, set with `\htmlId` or
       `\cssId`
    */
    id?: string;

    /** HTML attributes associated with element or its ancestores, set with
     * `\htmlData`
     */
    data?: Record<string, string | undefined>;

    /** The mode (math, text or LaTeX) */
    mode?: ParseMode;

    /** A LaTeX representation of the element */
    latex?: string;

    /** The style (color, weight, variant, etc...) of this element. */
    style?: Style;
  };
  ```

### Bold

The way bold is handled in LaTeX is particularly confusing, reflecting
limitations of the text rendering technology of the time.

Various attempts have been made over the years to improve the rendering of bold,
but this has resulted in inconsistent behavior. Furthermore, various
implementations of LaTeX and LaTeX-like systems have implemented bold in
different ways.

This release introduces a more consistent and intuitive handling of bold,
although it may result in different rendering of some formulas compared to some
implementations of LaTeX.

The original bold command in LaTeX is `\mathbf`. This command renders its
argument using a bold variant of the current font. However, only letters and
numbers can be rendered by this command. It does not affect symbols, operators,
or greek characters.

For example, `\mathbf{a+b}` will render as `𝐚+𝐛`, with the `a` and `b` in bold,
but the `+` in normal weight. Characters rendered by `\mathbf` are rendered
upright, even if they would have been rendered as italic otherwise.

The `\boldsymbol` command is an alternative to `\mathbf` that affects more
characters, including Greek letters and symbols. It does not affect the style of
the characters, so they remain italic if they were italic before. However, the
inter-character spacing and italic correction may not be rendered correctly.

The `\bm` command from the `bm` package is a more modern alternative that
affects even more characters. It also preserves the style of the characters, so
they remain italic if they were italic before. The inter-character spacing and
italic correction are handled correctly.

The `\bm` command is recommended over `\boldsymbol` and `\mathbf`. However, it
is not part of the standard LaTeX distribution, so it may not always be
available.

When serializing to LaTeX, MathLive will now use `\mathbf` when possible, and
fall back to `\bm` when not. This should result in more consistent rendering of
bold text.

When parsing, MathLive will interpret both `\mathbf`, `\boldsymbol` and `\bm` as
bold.

The bold style is now consistently inherited by sub-expressions.

Similarly, when applying a bold style using `mf.applyStyle({weight: "bold"})`,
the bold attribute is applied to the entire selection, not just the letters and
numbers.

### Mode Switching

- **#2375** The `switch-mode` command has two optionals arguments, a prefix and
  suffix. The prefix is inserted before the mode switch, and the suffix after.
  The command was behaving incorrectly. It now behaves as expected.
- It is now possible to roundtrip between math and text mode. For example,
  selecting a fraction `\frac{a}{b}` and pressing `alt+shift+T` will convert the
  selection to `(a)/(b)`. Pressing `alt+shift+T` again will convert it back to
  `\frac{a}{b}`.
- When in LaTeX mode, changing the selection would sometimes unexpectedly exit
  LaTeX mode, for example after the Select All command. This has been fixed.

### New Features

- **`\href`**

  The `\href{url}{content}` command, a MathJax extension that allows a link to
  be associated with some content, is now supported.

  Clicking on the content will open the link. By default, the link is opened in
  a new window, and only links with a HTTP, HTTPS or FILE protocol are allowed.
  This can be controlled by the new `MathfieldElement.openUrl` property. This
  property is a function with a single argument, the URL to be opened, that is
  called when the content of the `\href` command is clicked on.

- **Tooltip appearance**

  Added CSS variables to control the appearance of the toolip displayed with
  `\mathtip` and `\texttip`:
  - `--tooltip-border`
  - `--tooltip-color`
  - `--tooltip-background-color`
  - `--tooltip-box-shadow`
  - `--tooltip-border-radius`.

- The `maxMatrixCols` property has been added that specifies the maximum number
  of columns that a matrix may have. The default value is 10, which follows the
  default value from the amsmath package. The property applies to all of the
  matrix environments (`matrix`, `pmatrix`, `bmatrix`, etc.). This property is
  also accessible via the `max-matrix-cols` attribute.
- The virtual keyboard now supports variants for shifted-keys. This includes
  support for Swedish specific characters such as `å`, `ä`, and `ö` and their
  uppercase variants.
- Accept `"true"` and `"false"` as values for on/off attributes in the
  `<math-field>` element, for example `<math-field smart-fence="true">`.
- Added a `target` property (a `MathfieldElement`) to the `onMenuSelect`
  arguments.
- **#2337** Added an option `MathfieldElement.restoreFocusWhenDocumentFocused`
  to control whether a mathfield that was previously focused regains focus when
  the tab or window regains focus. This is true by default and matches the
  previous behavior, and the behavior of the `<textarea>` element.
- An alternate syntax for selectors with arguments. Selectors are used for
  example to associate actions with a keycap, such as `switchKeyboardLayer`. The
  previous syntax was `command: ["switchKeyboardLayer", "alt-layer"]`, the new
  syntax is `command: 'switchKeyboardLayer("alt-layer")'`. This is more concise
  and easier to read.

### Issues Resolved

- **#2387** When using a macro, the spacing around the macro was incorrect in
  some cases.
- **#2370** The order of the `keydown` and `input` event is now consistent with
  the `<textarea>` element.
- **#2369** After typing a shortcut, using the backspace key could result in
  unexpected behavior. Now, pressing the backspace key after a shortcut has been
  typed will undo the conversion of the shortcut.
- **#2380** In some cases, when using the menu, some spurious focus/blur events
  would be dispatched.
- **#2384** When using repeating decimals after a comma (i.e. `123{,}4(1)`), do
  not use a `\left...\right` command in order to get the proper spacing.
- **#2349** The positioning of subscripts for extensible symbols, such as `\int`
  was incorrect.
- **#2326** The Cut and Copy commands in the context menu are now working
  correctly in Safari.
- **#2309** When using styled text (e.g. `\textit{}`), the content could
  sometimes be serialized with an unnecessary `\text{}` command, i.e.
  `\text{\textit{...}}`.
- **#2376** When `smart-fence` was off, the `{` and `}` keys would not insert
  braces.
- **#2273** Using one of the Chinese locales would result in a runtime error.
- **#2355** When pressing the down arrow key in `\sqrt[#?]{1}` from the `#?`
  position, a runtime exception would occur.
- **#2298** When using screen readers, pressing the spacebar would not always
  correctly focus the mathfield.
- **#2297** In some cases, when using touch input, the previously selected item
  in a context menu would appear to be selected.
- **#2289** When changing the value of the mathfield, the selection is now
  preserved. In addition, when using a controlled component with React an
  unnecessary update is avoided.
- **#2282** Don't display selection when the mathfield is not focused
- **#2280** Handle better very deeply nested expressions
- **#2261** When a style was applied to an empty range, the style was ignored.
- **#2208** When setting a variant style (i.e. blackboard, fraktur, etc...) the
  style is no longer adopted by subsequent characters.
- **#2104**, **#2260** When replacing the selection by typing, the new content
  would not always be correctly styled. The content now inherits the style of
  the selection, or the style of the insertion point if the selection is
  collapsed.
- Better handle the case where the mathlive library gets loaded before the DOM
  is constructed.
- On Safari, the Insert Matrix submenu was displayed incorrectly.
- When the mathfield is an iframe, the `before-virtual-keyboard-toggle` and
  `virtual-keyboard-toggle` events are now dispatched on the
  `window.mathVirtualKeyboard` object of the iframe. This can be used to detect
  a request (and prevent) for the virtual keyboard to be displayed.
- If the unknown in an expression was a complex identifier, such as
  `\mathcal{C}` it would not be displayed correctly in the "Solve for" menu.
- The `\mathrlap` command was incorrectly rendering like `\mathllap`.

## 0.98.6 _2024-01-27_

### New Features

- Added `StaticRenderOptions.TeX.className` to specify that an element with the
  specified class name should be rendered as a LaTeX formula.
- **#2273** Added a `--keycap-width` CSS variable to specify the width of a
  keycap in a virtual-keyboard. By default, if the CSS variable is not
  specified, the width of the keycap is calculated based on the width of the
  parent container. However, this requires browser that support the `cq` CSS
  unit. If the browser does not support the `cq` CSS unit, this CSS variable can
  be used to specify the width of the keycap. (See **#2028**, **#2133**)
- **#2255** Support for `gather*` environment
- **#2242** A virtual keyboard keycap can now include a tooltip for its shifted
  variant.

### Issues Resolved

- When using some APIs such as `renderToMarkup()` or `renderToMathML()` in a
  server-side environment, a runtime error would occur.
- When tabbing in a mathfield with multiple prompts, tab out of the mathfield
  when the last or first prompt is reached.
- **#2243##, **#2245\*\* Unicode characters such as `²` or `ℂ` are now
  interpreted as their LaTeX equivalent only when in math mode.
- **#2237** The command `\iff` now renders correctly
- **#2246** Changing the `mf.value` property would not always update the value
  of the mathfield.
- **#2244** Worked around an issue in Safari on iOS where doing a double-tap on
  the virtual keyboard would result in the mathfield losing focus and the
  virtualy keyboard closing.
- **#2252** At some viewport sizes, the integral sign in the symbols virtual
  keyboard would be clipped.
- **#2235** Improved serialization to ASCIIMath.
- Avoid conflicts with some class names when rendering static math.
- When using `renderMathToElement()` or `renderMathInDocument()`, coalesce
  adjacent text nodes.
- Correctly parse the `\cfrac` optional alignment argument
- The commands `\bf`, `\bfseries`, `\mdseries`, `\upshape`, `\itshape`,
  `\slshape`, `\scshape`, `\rmfamily`, `\sffamily`, `\ttfamily` are now
  interpreted correctly.
- The command `\operatorname` is now spoken correctly
- **#2152** On Safari, fill-in-the-blank prompts containing a fraction were
  rendered incorrectly.
