# Editing a derivation in MathLive

The mathfield uses the structure at the caret to choose a continuation. It does
not evaluate expressions or check whether a statement is true.

## Try it with the keyboard

1. Type `x=1` and press **Enter**. The second row starts with an aligned `=`.
   Type a different supported relation to replace the suggested one.
2. Start with `x=1\iff y<4` and press **Enter**. MathLive continues the logical
   step. Type `x` and press **Tab** to reuse the inner `<`. Type `3` and press
   **Enter** to repeat ⇔. Typing `x<3` directly gives the same result.
   Press **Tab** on the empty suggestion to continue at `<` instead.
3. At the end of an equation, press **Tab** to add a comment when there is no
   deeper step. **Ctrl+Alt+M** goes directly to the comment or back to the math.
   On English QWERTY and French AZERTY, type `"` to switch between text and
   math within the comment. For example, type `Use "x" here` to write the
   variable in math mode. **Enter** leaves
   the comment on its original row.
4. Try `x^2=16\iff |x|=\sqrt{16}`. Press **Enter**, then **Tab** to change
   the suggested ⇔ to the inner =. Type `4` and press **Enter** twice.
   The first Enter repeats = and the second returns to ⇔ on the same row.
   Tab only descends when an existing deeper step is available.
5. **Shift+Tab** centers an empty continuation directly. Enter at the
   outermost suggestion does the same. To put the first proposition on a
   separate line, start the centered row with a logical connector and a
   complete proposition. Enter then repeats that connector.
6. **Backspace** removes the suggested operator while keeping its position.
   Press it again on a wholly empty generated row to cancel the continuation.
   You can also replace a suggestion directly, including with shortcuts
   such as `>=`, `<=` and `!=`.

To switch layouts, put the caret just before the first outer operator in
`x^2=1\iff |x|=1` and press **Enter**. The first proposition stays on
its own line. The caret moves before ⇔ and the remaining steps stay aligned.
The first comment moves with its operator to the second line. Later comments
stay beside their steps. **Backspace** before the sign joins the first two
lines and brings the comment back. Each change is one undo step.

At a compatible row boundary, **Delete** and **Backspace** join adjacent steps.
**Home** and **End** move to row edges. Hold **Shift** to select. **Ctrl+Home**
and **Ctrl+End** move to field edges. On macOS use Command with Left/Right for
row edges or Up/Down for field edges.

Use **Home**, then **Shift+End** to select a row and **Shift+Down** to extend the selection.
The menu command `convertToCases` groups two or more complete equations in a
single column pair. Annotated rows and multi-axis layouts keep their existing
structure. Undo restores the previous selection.

## Host behavior

The `experimentalRowContinuation` option defaults to `'auto'`. A single
expression such as `x+1` keeps the usual Tab focus traversal and Enter behavior.
Enter repeats a supported operator with at least one complete side, such as
`x=`, `=1` or `A\iff`. A bare operator does not start a derivation. Adding
the missing left operand moves the aligned signs together. Tab from a
comment can leave the field. Placeholders, nested inputs, composition and
explicit keybindings keep priority.

Set the option to `true` for a dedicated multiline editor that also accepts
standalone expressions. Set it to `false`
to disable contextual row keys. Hosts can also invoke commands such as
`toggleRowComment`, `selectRow` and `convertToCases` directly.

## Spacing

When Tab completes a written operand, the logical connectors line up. Each
inner relation stays next to its own operand with normal math spacing.
Explicit alignment columns in imported LaTeX retain their declared layout.
LaTeX alone does not store the editing history that distinguishes these cases.

## Limits

Definitions continue with equality. Membership can stand on its own row.
Function arrows and ambiguous mixed chains do not imply a repeated operator. The
recognition limits are 128 top-level atoms, eight relations in a chain and four
alignment pairs. A fresh LaTeX import reconstructs positions from written
operators. Unwritten choices belong to the editing history.

Simple systems with shared variables can align matching terms without reordering
them. Adjacent compatible one-column `cases` systems can share widths, even
when some terms are absent. One row must show the full variable order.
Signed results, fractions and radicals stay intact. Explicit right-aligned numeric columns can align decimals. Other layouts
keep their authored order. Row splitting and joining require compatible cells so
an edit cannot silently discard unrelated math or notes.

## Systems and matrices

After leaving the last cell, type the first connector where you want it.
For example, write two systems separated by `\iff` and press **Enter**.
The next row begins with ⇔ beneath the original. Alternatively, press
**Enter** after a complete standalone system, start the next line with
`\iff` and another system, then press **Enter**. The first system stays
above the second. Both layouts also work with matrix equalities and
`\sim` for row equivalence. Left and Right cross cell and row boundaries in reading order. Up and Down
stay in the column and can cross into the adjacent step at a matrix or system
edge. A fenced array has no extra cursor stops just inside its delimiters.

For a block matrix, use a fenced TeX array such as
`\left(\begin{array}{rr|r}1&0&3\\\hline 0&1&2\end{array}\right)`.
Open the MathLive menu from a cell to toggle an internal line after its
row or column. Hosts can call `toggleArraySeparator` with `row` or `column`.
These commands target arrays with an explicit column format.

Inside a completed matrix or system, **Ctrl+Alt+M**
opens a math column for row operations. Use **Shift+Enter** to advance to the next
operation without adding a row. At the last operation the caret stays put.
The same shortcut restores the original caret position. If you advance to a
different row, it returns to the corresponding column and nearest available
position. Each matrix has its own operation column immediately to its right.
Typing after the closing delimiter continues after that block.
Outside the matrix the shortcut
continues to open a regular text comment. The operation column is a standard
one-column array following `\qquad`. Row correspondence uses position and
equal row counts. If you change the number of rows, edit both arrays to
match. No operation is evaluated.
