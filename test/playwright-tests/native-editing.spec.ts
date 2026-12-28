import { test, expect } from '@playwright/test';
import type { MathfieldElement } from '../../src/public/mathfield-element';

test.beforeEach(async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');
  await page.evaluate(() =>
    window.customElements.whenDefined('math-field').then(() => true)
  );
  const field = page.locator('#mf-1');
  await field.evaluate((f: MathfieldElement) => f.focus());
  await expect(field.getByRole('textbox')).toBeFocused();
});

test('Enter continues a complete equation unless explicitly disabled', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  const read = () => field.evaluate((f: MathfieldElement) => f.value);
  await page.keyboard.type('x=1');
  await page.keyboard.press('Enter');
  expect(await read()).toContain('\\begin{alignedat}');
  await field.evaluate((f: MathfieldElement) => {
    f.experimentalRowContinuation = false;
    f.value = 'x=1';
    f.position = f.lastOffset;
  });
  await page.keyboard.press('Enter');
  expect(await read()).toBe('x=1');
});

test('Tab after an operand reuses the inner relation and Undo restores the operand', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  const read = () =>
    field.evaluate((f: MathfieldElement) => ({
      latex: f.value,
      selection: f.selection,
    }));
  await field.evaluate((f: MathfieldElement) => {
    f.value = 'x=1\\iff y<4';
    f.position = f.lastOffset;
  });
  await page.keyboard.press('Enter');
  await page.keyboard.type('x');
  const before = await read();
  await page.keyboard.press('Tab');
  const after = await read();
  expect(after.latex.match(/</g)).toHaveLength(2);
  await field.evaluate((f: MathfieldElement) => f.executeCommand('undo'));
  expect(await read()).toEqual(before);
  await field.evaluate((f: MathfieldElement) => f.executeCommand('redo'));
  expect(await read()).toEqual(after);
});

test('keyboard comments preserve embedded math on Enter', async ({ page }) => {
  const field = page.locator('#mf-1');
  await page.keyboard.type('x=1');
  await page.keyboard.press('Control+Alt+KeyM');
  await page.keyboard.type('Use ');
  await page.keyboard.press('Alt+Shift+KeyT');
  await page.keyboard.type('z');
  await page.keyboard.press('Alt+Shift+KeyT');
  await page.keyboard.type(' now');
  await page.keyboard.press('Enter');
  const source = await field.evaluate((f: MathfieldElement) => f.value);
  expect(source).toContain('\\begin{alignedat}');
  expect(source).toMatch(/Use.*z.*now/);
  await expect(field.getByRole('textbox')).toBeFocused();
});

test('Tab leaves a row comment for the next field by default', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  await page.keyboard.type('x=1');
  await page.keyboard.press('Tab');
  expect(await field.evaluate((f: MathfieldElement) => f.mode)).toBe('text');
  await page.keyboard.type('given');
  await page.keyboard.press('Tab');
  await expect(field).not.toBeFocused();
  await expect(page.locator('#mf-2')).toBeFocused();
});

test('Tab descends once to the existing relation and Shift+Tab centers once', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  await field.evaluate((f: MathfieldElement) => {
    f.value = 'x=1\\iff y<4';
    f.position = f.lastOffset;
  });
  const read = () =>
    field.evaluate((f: MathfieldElement) => [f.value, f.selection, f.mode]);
  await page.keyboard.press('Enter');
  expect((await read())[0]).toContain('& \\iff\\end');
  await page.keyboard.press('Tab');
  const pending = await read();
  expect(pending[0]).toContain('& <\\end');
  for (let i = 0; i < 2; i++) {
    await page.keyboard.press('Tab');
    await expect(field.getByRole('textbox')).toBeFocused();
    expect(await read()).toEqual(pending);
  }
  await page.keyboard.press('Shift+Tab');
  expect((await read())[0]).toContain('\\begin{gathered}');
  await page.keyboard.press('Control+z');
  expect(await read()).toEqual(pending);
});

test('direct relation replacement is a single undoable edit', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  const read = () => field.evaluate((f: MathfieldElement) => f.value);
  await page.keyboard.type('x=1');
  await page.keyboard.press('Enter');
  const pending = await read();
  await page.keyboard.type('=');
  expect(await read()).toEqual(pending);
  await page.keyboard.type('<');
  expect(await read()).toEqual(pending.replace('=\\end', '<\\end'));
  await page.keyboard.press('Control+z');
  expect(await read()).toEqual(pending);
  await page.keyboard.press('Control+Shift+z');
  await page.keyboard.type('4');
  await page.keyboard.press('Enter');
  expect(await read()).toMatch(/& <4.*& <\\end/);
});

test('inner comparisons keep native spacing with unequal operands', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  await field.evaluate((f: MathfieldElement) => {
    f.value = 'x=1\\iff y<4';
    f.position = f.lastOffset;
  });
  const comparisons = () =>
    field.evaluate(async (f: MathfieldElement) => {
      await document.fonts.ready;
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve))
      );
      const walker = document.createTreeWalker(
        f.shadowRoot!.querySelector('.ML__latex')!,
        NodeFilter.SHOW_TEXT
      );
      const glyphs: { char: string; x: number; right: number; y: number }[] =
        [];
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const range = document.createRange();
        const text = n.textContent ?? '';
        for (let i = 0; i < text.length; i++) {
          range.setStart(n, i);
          range.setEnd(n, i + 1);
          const b = range.getBoundingClientRect();
          if (b.width > 0) {
            glyphs.push({
              char: text[i],
              x: b.x,
              right: b.right,
              y: b.top + b.height / 2,
            });
          }
        }
      }
      return glyphs
        .filter((g) => g.char === '<')
        .map((g) => ({
          x: g.x,
          gap:
            g.x -
            Math.max(
              ...glyphs
                .filter((h) => h.right <= g.x && Math.abs(h.y - g.y) < 8)
                .map((h) => h.right)
            ),
        }));
    });
  const [initial] = await comparisons();
  await page.keyboard.press('Enter');
  await page.keyboard.type('x+123');
  await page.keyboard.press('Tab');
  await page.keyboard.type('3');
  await page.keyboard.press('Enter');
  expect(await comparisons()).toHaveLength(2);
  await page.keyboard.press('Tab');
  const after = await comparisons();
  expect(after).toHaveLength(3);
  for (const op of after.slice(0, 2))
    expect(Math.abs(op.gap - initial.gap)).toBeLessThan(3);
  expect(Math.abs(after[2].x - after[1].x)).toBeLessThan(3);
});

test('clicking beyond a row puts the caret at that row’s end', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  await field.evaluate((f: MathfieldElement) => {
    f.style.width = '400px';
    f.value = String.raw`\begin{alignedat}{1}x&=1\\y&=2\end{alignedat}`;
  });
  for (const [digit, offset] of [
    ['1', 5],
    ['2', 10],
  ] as const) {
    const rect = await field
      .getByText(digit, { exact: true })
      .first()
      .boundingBox();
    await page.mouse.click(rect!.x + 100, rect!.y + rect!.height / 2);
    expect(await field.evaluate((f: MathfieldElement) => f.position)).toBe(
      offset
    );
  }
});

test('forward Tab leaves a comment on a generated row without selecting its text', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  await page.keyboard.type('x=1');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Control+Alt+KeyM');
  await page.keyboard.type('note');
  const before = await field.evaluate((f: MathfieldElement) => [
    f.value,
    f.selection,
  ]);
  expect(before[0]).toContain('note');
  await page.keyboard.press('Tab');
  await expect(page.locator('#mf-2')).toBeFocused();
  expect(
    await field.evaluate((f: MathfieldElement) => [f.value, f.selection])
  ).toEqual(before);
});

test('Enter returns from the inner equality to the logical step', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  await field.evaluate((f: MathfieldElement) => {
    f.value = String.raw`x^2=16\iff |x|=\sqrt{16}`;
    f.position = f.lastOffset;
  });
  const read = () =>
    field.evaluate((f: MathfieldElement) => ({
      value: f.value,
      selection: f.selection,
    }));
  await page.keyboard.press('Enter');
  expect((await read()).value).toMatch(/& \\iff\\end/);
  await page.keyboard.press('Tab');
  expect((await read()).value).toMatch(/& =\\end/);
  await page.keyboard.type('4');
  await page.keyboard.press('Enter');
  const inner = await read();
  expect(inner.value).toMatch(/=4.*& =\\end/);
  await page.keyboard.press('Enter');
  const outer = await read();
  expect(outer.value).toMatch(/=4.*& \\iff &  & \\end/);
  await page.keyboard.press('Control+z');
  expect(await read()).toEqual(inner);
  await page.keyboard.press('Control+Shift+z');
  expect(await read()).toEqual(outer);
});

test('two Backspaces cancel only the generated row and restore the original caret', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  const read = () =>
    field.evaluate((f: MathfieldElement) => ({
      value: f.value,
      selection: f.selection,
    }));
  await page.keyboard.type('x=1');
  const original = await read();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Backspace');
  const empty = await read();
  expect(empty.value).toMatch(/x & =1\\\\  & \\end/);
  await page.keyboard.press('Backspace');
  expect(await read()).toEqual(original);
  await page.keyboard.press('Control+z');
  expect(await read()).toEqual(empty);
  await page.keyboard.press('Control+Shift+z');
  expect(await read()).toEqual(original);
});

for (const [keys, command] of [
  ['<=', '\\le'],
  ['>=', '\\ge'],
  ['!=', '\\ne'],
  ['≥', '\\ge'],
]) {
  test(
    'replace and repeat the suggested relation with ' + keys,
    async ({ page }) => {
      const field = page.locator('#mf-1');
      await page.keyboard.type('x=1');
      await page.keyboard.press('Enter');
      await page.keyboard.type(keys + '1');
      await page.keyboard.press('Enter');
      const value = await field.evaluate((f: MathfieldElement) => f.value);
      expect(value).toContain('& ' + command + '1');
      expect(value.endsWith('& ' + command + '\\end{alignedat}')).toBe(true);
    }
  );
}

test('a centered proposition can start its own logical chain', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  await page.keyboard.type('x=1');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.type('⇔(x-1)=0');
  await page.keyboard.press('Enter');
  expect(await field.evaluate((f: MathfieldElement) => f.value)).toMatch(
    /gathered.*x & =1.*\\Leftrightarrow.*=0.*\\Leftrightarrow\\end/
  );
});

test('a repeated suggestion can begin a longer shortcut', async ({ page }) => {
  const field = page.locator('#mf-1');
  await page.keyboard.type('x>1');
  await page.keyboard.press('Enter');
  await page.keyboard.type('>=3');
  expect(await field.evaluate((f: MathfieldElement) => f.value)).toContain(
    '& \\ge3'
  );
});

for (const hostEdit of [false, true]) {
  test(
    'shortcut veto preserves ' +
      (hostEdit ? 'host edits' : 'the provisional key'),
    async ({ page }) => {
      const field = page.locator('#mf-1');
      await page.keyboard.type('x=1');
      await page.keyboard.press('Enter');
      await page.keyboard.type('>');
      const before = await field.evaluate((f: MathfieldElement, change) => {
        f.addEventListener(
          'beforeinput',
          (e) => {
            e.preventDefault();
            if (change) f.value = 'k=9';
          },
          { once: true }
        );
        return f.value;
      }, hostEdit);
      await page.keyboard.type('=');
      expect(await field.evaluate((f: MathfieldElement) => f.value)).toBe(
        hostEdit ? 'k=9' : before
      );
    }
  );
}

test('neighboring systems share variable positions without inserting missing terms', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  const source = String.raw`\begin{gathered}\begin{cases}x+2y-z=1\\22x+y+z=4\\-x+y+2z=-3\end{cases}\\\iff\\\begin{cases}x+2y-z=1\\-3y+3z=2\\3y+z=-\sqrt{2}\end{cases}\end{gathered}`;
  const result = await field.evaluate(async (f: MathfieldElement, value) => {
    f.value = value;
    await document.fonts.ready;
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve))
    );
    const glyphs = Array.from(
      f.shadowRoot!.querySelectorAll('.ML__latex [data-atom-id]')
    ).filter((e) => !e.children.length);
    return {
      value: f.value,
      columns: Array.from('xyz=', (c) =>
        glyphs
          .filter((e) => e.textContent === c)
          .map((e) => e.getBoundingClientRect().left)
      ),
    };
  }, source);
  expect(result.value).not.toContain('0');
  expect(result.columns.map((xs) => xs.length)).toEqual([4, 6, 6, 6]);
  for (const xs of result.columns)
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThanOrEqual(1);
});

const system = String.raw`\begin{cases}x+y=5\\x-y=1\end{cases}`;
const matrix = String.raw`\begin{pmatrix}1&2\\3&4\end{pmatrix}`;
const augmented = String.raw`\left(\begin{array}{rr|r}1&1&5\\1&-1&1\end{array}\right)`;

for (const [name, operand, op] of [
  ['systems', system, '\\iff'],
  ['matrix equality', matrix, '='],
  ['row equivalence', augmented, '\\sim'],
  ['logical matrices', matrix, '\\iff'],
  ['system equality', system, '='],
]) {
  for (const separate of [false, true]) {
    test(
      name + ' continue ' + (separate ? 'below' : 'inline'),
      async ({ page }) => {
        const field = page.locator('#mf-1');
        const read = () =>
          field.evaluate((f: MathfieldElement) => ({
            value: f.value,
            selection: f.selection,
          }));
        await field.evaluate(
          (f: MathfieldElement, s) => {
            f.value = s;
            f.position = f.lastOffset;
          },
          separate ? operand : operand + op + operand
        );
        if (separate) {
          await page.keyboard.press('Enter');
          expect((await read()).value).toContain('gathered');
          await field.evaluate(
            (f: MathfieldElement, v) => f.insert(v, { format: 'latex' }),
            op + operand
          );
        }
        const before = await read();
        await page.keyboard.press('Enter');
        const after = await read();
        expect(after.value).toContain('& ' + op + '\\end{alignedat}');
        expect(after.value.includes('gathered')).toBe(separate);
        await page.keyboard.press('Control+z');
        expect(await read()).toEqual(before);
        await page.keyboard.press('Control+Shift+z');
        expect(await read()).toEqual(after);
        await field.evaluate(
          (f: MathfieldElement, v) => f.insert(v, { format: 'latex' }),
          operand
        );
        await page.keyboard.press('Enter');
        const continued = await read();
        expect(continued.value.split('& ' + op)).toHaveLength(4);
        const points = await field.evaluate(async (f: MathfieldElement) => {
          await document.fonts.ready;
          await new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve))
          );
          return [...f.shadowRoot!.querySelectorAll('.ML__mtable')]
            .filter((e) => !e.querySelector('.ML__mtable'))
            .map((e) => e.getBoundingClientRect().left);
        });
        expect(points).toHaveLength(3);
        if (!separate) expect(points[0]).toBeLessThan(points[1]);
        const aligned = points.slice(separate ? 0 : 1);
        expect(Math.max(...aligned) - Math.min(...aligned)).toBeLessThan(2);
      }
    );
  }
}

// A frame can replace the table between separate geometry reads.
async function waitForArrayRender() {
  await document.fonts.ready;
  await new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(resolve))
  );
}

test('augmented array rules render, serialize and undo independently', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  await field.evaluate((f: MathfieldElement, s) => {
    f.value = s;
    f.position = 3;
  }, augmented);
  const read = () => field.evaluate((f: MathfieldElement) => f.value);
  for (const axis of ['row', 'column'] as const) {
    expect(
      await field.evaluate(
        (f: MathfieldElement, a) =>
          f.executeCommand(['toggleArraySeparator', a]),
        axis
      )
    ).toBe(true);
  }
  const marked = await read();
  expect(marked).toContain('{r|r|r}');
  expect(marked).toContain('\\hline');
  await field.evaluate(waitForArrayRender);
  const line = field.locator('.ML__horizontal-separator');
  await expect(line).toHaveCount(1);
  const bounds = await field.locator('.ML__mtable').boundingBox();
  const rule = await line.boundingBox();
  expect(rule!.width).toBeCloseTo(bounds!.width, 0);
  expect(Math.abs(rule!.y - bounds!.y - bounds!.height / 2)).toBeLessThan(2);
  await page.keyboard.press('Control+z');
  expect(await read()).toContain('{rr|r}');
  await page.keyboard.press('Control+z');
  expect(await read()).toBe(augmented);
  await page.keyboard.press('Control+Shift+z');
  await page.keyboard.press('Control+Shift+z');
  expect(await read()).toBe(marked);
  await field.evaluate((f: MathfieldElement, s) => {
    f.value = '';
    f.value = s;
  }, marked);
  await expect(line).toHaveCount(1);
  await expect(field.locator('.ML__vertical-separator')).toHaveCount(2);
});

test('the matrix operation shortcut preserves the inner row and outer chain', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  await field.evaluate((f: MathfieldElement, s) => {
    f.value = 'A=' + s;
    f.position = f.lastOffset - 1;
  }, matrix);
  await page.keyboard.press('Control+Alt+m');
  await page.keyboard.type('F');
  await page.keyboard.press('Control+Alt+m');
  const val = () => field.evaluate((f: MathfieldElement) => f.value);
  expect(await val()).toContain(
    String.raw`\qquad\begin{array}{l}\\ F\end{array}`
  );
  await page.keyboard.press('Control+Alt+m');
  await page.keyboard.type('G');
  expect(await val()).toContain('FG');
  await field.evaluate((f: MathfieldElement) => {
    f.position = f.lastOffset;
  });
  await page.keyboard.press('Enter');
  expect(await val()).toContain('FG\\end{array}\\\\  & =\\end{alignedat}');
});

for (const left of [String.raw`(A\mid I)`, String.raw`\left(A\mid I\right)`]) {
  test(
    'the outer equality ignores the block separator in ' + left,
    async ({ page }) => {
      const field = page.locator('#mf-1');
      await field.evaluate(
        (f: MathfieldElement, s) => {
          f.value = s;
          f.position = f.lastOffset;
        },
        left + '=' + augmented
      );
      await page.keyboard.press('Enter');
      const value = await field.evaluate((f: MathfieldElement) => f.value);
      expect(value).toContain('\\mid');
      expect(value).toContain('& =\\end{alignedat}');
    }
  );
}

test('vertical rules do not stretch the surrounding fences', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  for (const rows of [2, 4]) {
    const source = String.raw`\left(\begin{array}{rr|r}${Array(rows).fill('1&2&3').join('\\\\')}\end{array}\right)`;
    await field.evaluate((f: MathfieldElement, s) => {
      f.value = s;
    }, source);
    await field.evaluate(waitForArrayRender);
    const rule = field.locator('.ML__vertical-separator');
    await expect(rule).toBeVisible();
    const bounds = await field.locator('.ML__left-right').boundingBox();
    const height = (await rule.boundingBox())!.height;
    expect(bounds!.height).toBeLessThan(height * 1.25);
    expect(bounds!.height).toBeGreaterThanOrEqual(height - 1);
  }
});

test('arrow keys cross row and fence boundaries without editing the array', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  const initial = await field.evaluate((f: MathfieldElement, s) => {
    f.value = s;
    f.position = 0;
    return f.value;
  }, augmented);
  const position = () => field.evaluate((f: MathfieldElement) => f.position);
  for (const [key, offset] of [
    ['ArrowRight', 2],
    ['ArrowDown', 8],
    ['ArrowLeft', 7],
    ['ArrowRight', 8],
    ['ArrowUp', 2],
    ['ArrowLeft', 0],
  ] as const) {
    await page.keyboard.press(key);
    expect(await position()).toBe(offset);
  }
  await field.evaluate((f: MathfieldElement) => {
    f.position = f.lastOffset;
  });
  await page.keyboard.press('ArrowLeft');
  expect(await position()).toBe(14);
  await page.keyboard.press('ArrowRight');
  expect(await position()).toBe(16);
  expect(await field.evaluate((f: MathfieldElement) => f.value)).toBe(initial);
});

for (const [label, source] of [
  ['system', system],
  ['matrix', matrix],
]) {
  test(
    'vertical arrows enter the adjacent ' + label + ' and return',
    async ({ page }) => {
      const field = page.locator('#mf-1');
      await field.evaluate((f: MathfieldElement, s) => {
        f.value = String.raw`\begin{gathered}${s}\\\iff${s}\end{gathered}`;
        f.position = 3;
      }, source);
      await expect(field.locator('.ML__mtable').last()).toBeVisible();
      const position = () =>
        field.evaluate((f: MathfieldElement) => f.position);
      await page.keyboard.press('ArrowDown');
      const second = await position();
      expect(second).toBeGreaterThan(3);
      await page.keyboard.press('ArrowDown');
      expect(await position()).toBeGreaterThan(second);
      await page.keyboard.press('ArrowUp');
      expect(await position()).toBe(second);
      await page.keyboard.press('ArrowUp');
      expect(await position()).toBe(3);
    }
  );
}

test('Shift+Enter moves through existing operations only', async ({ page }) => {
  const field = page.locator('#mf-1');
  await field.evaluate((f: MathfieldElement, s) => {
    f.value = s;
    f.position = 2;
  }, matrix);
  await page.keyboard.press('Control+Alt+m');
  await page.keyboard.type('F');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('G');
  const read = () =>
    field.evaluate((f: MathfieldElement) => [f.value, f.position]);
  const last = await read();
  expect(last[0]).toContain(String.raw`\begin{array}{l}F\\ G\end{array}`);
  await page.keyboard.press('Shift+Enter');
  expect(await read()).toEqual(last);
  await page.keyboard.press('Control+Alt+m');
  expect((await read())[1]).toBe(6);
});

test('centering a matrix equality stays in math mode', async ({ page }) => {
  const field = page.locator('#mf-1');
  await field.evaluate((f: MathfieldElement, s) => {
    f.value = 'A^2=' + s + s;
    f.position = f.lastOffset;
  }, matrix);
  await page.keyboard.press('Enter');
  await page.keyboard.press('Shift+Tab');
  expect(await field.evaluate((f: MathfieldElement) => f.mode)).toBe('math');
  await page.keyboard.type('y=2');
  expect(await field.evaluate((f: MathfieldElement) => f.value)).toContain(
    String.raw`\\ y=2\end{gathered}`
  );
});

const inlineChain = String.raw`\begin{alignedat}{1}x^2=1&\iff |x|=1\\&\iff x=1\lor x=-1\end{alignedat}`;

// Untouched imports can retain verbatim LaTeX. A structural join uses
// MathLive's normal array spacing, whereas undo restores the exact source.
const serializedMatrix = String.raw`\begin{pmatrix}1 & 2\\ 3 & 4\end{pmatrix}`;
for (const [name, source, position, joined] of [
  ['a logical derivation', inlineChain, 7],
  [
    'a distributed axis with comments',
    String.raw`\begin{alignedat}{3}x=1 & \iff & y & =2 &  & \qquad\text{first}\\  & \iff & z & =3 &  & \qquad\text{next}\end{alignedat}`,
    4,
  ],
  ['a raw annotated equivalence', String.raw`x=1\iff y=2\qquad\text{note}`, 3],
  ['a raw equivalence', String.raw`x^2=1\iff |x|=1`, 6],
  [
    'a matrix equality',
    matrix + '=' + matrix,
    9,
    serializedMatrix + '=' + serializedMatrix,
  ],
  ['a system equivalence', system + '\\iff' + system, 13],
  [
    'a chain with comments',
    String.raw`\begin{alignedat}{2}x&=1&&\qquad\text{first}\\&=2&&\qquad\text{next}\end{alignedat}`,
    2,
    String.raw`\begin{alignedat}{2}x & =1 &  & \qquad\text{first}\\  & =2 &  & \qquad\text{next}\end{alignedat}`,
  ],
] as const) {
  test(
    'first operator break and join are single undo steps for ' + name,
    async ({ page }) => {
      const field = page.locator('#mf-1');
      const read = () =>
        field.evaluate((f: MathfieldElement) => ({
          value: f.value,
          position: f.position,
          mode: f.mode,
        }));
      await field.evaluate(
        (f: MathfieldElement, { source, position }) => {
          f.value = source;
          f.position = position;
        },
        { source, position }
      );
      const inline = await read();
      await page.keyboard.press('Enter');
      const separate = await read();
      expect(separate.value).toMatch(/^\\begin\{gathered\}/);
      expect(separate.mode).toBe('math');
      if (name === 'a raw annotated equivalence') {
        expect(separate.value).toBe(
          String.raw`\begin{gathered}x=1\\ \iff y=2\qquad\text{note}\end{gathered}`
        );
      }
      if (name === 'a chain with comments') {
        expect(separate.value).toBe(
          String.raw`\begin{gathered}x\\ \begin{alignedat}{2} & =1 &  & \qquad\text{first}\\  & =2 &  & \qquad\text{next}\end{alignedat}\end{gathered}`
        );
      }
      await page.keyboard.press('Control+z');
      expect(await read()).toEqual(inline);
      await page.keyboard.press('Control+Shift+z');
      expect(await read()).toEqual(separate);
      await page.keyboard.press('Backspace');
      expect(await read()).toEqual({
        ...inline,
        value: joined ?? inline.value,
      });
      await page.keyboard.press('Control+z');
      expect(await read()).toEqual(separate);
      await page.keyboard.press('Control+Shift+z');
      expect(await read()).toEqual({
        ...inline,
        value: joined ?? inline.value,
      });
    }
  );
}

test('the first operator also breaks from the sign cell and aligns both following rows', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  await field.evaluate((f: MathfieldElement, s) => {
    f.value = s;
    f.position = 8;
  }, inlineChain);
  await page.keyboard.press('Enter');
  await expect(field.locator('.ML__leading-row')).toHaveCount(2);
  const result = await field.evaluate(async (f: MathfieldElement) => {
    await document.fonts.ready;
    const glyphs = Array.from(
      f.shadowRoot!.querySelectorAll('.ML__latex span')
    ).filter((e) => !e.children.length);
    const x = glyphs
      .filter((e) => e.textContent === 'x')
      .map((e) => e.getBoundingClientRect().left);
    const arrows = glyphs
      .filter((e) => e.textContent === '⟺')
      .map((e) => e.getBoundingClientRect().left);
    return { x, arrows, value: f.value };
  });
  expect(result.value).toContain(String.raw`x^2=1\\ \begin{alignedat}`);
  expect(result.arrows).toHaveLength(2);
  expect(Math.abs(result.arrows[0] - result.arrows[1])).toBeLessThan(1);
  expect(result.x).toHaveLength(4);
  expect(Math.abs(result.x[0] - result.x[2])).toBeLessThan(2);
});

test('vetoing a first operator break preserves the expression and caret', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  const initial = await field.evaluate((f: MathfieldElement, s) => {
    f.value = s;
    f.position = 7;
    f.addEventListener('beforeinput', (e) => e.preventDefault(), {
      once: true,
    });
    return f.value;
  }, inlineChain);
  await page.keyboard.press('Enter');
  expect(
    await field.evaluate((f: MathfieldElement) => [f.value, f.position])
  ).toEqual([initial, 7]);
});

test('a saved operator break can rejoin with both annotations intact', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  const source = String.raw`\begin{alignedat}{2}x=1 & \iff y=2 &  & \qquad\text{use }z\\  & \iff y-2=0 &  & \qquad\text{next}\end{alignedat}`;
  await field.evaluate((f: MathfieldElement, latex) => {
    f.value = latex;
    f.position = 4;
  }, source);
  await page.keyboard.press('Enter');
  const saved = await field.evaluate((f: MathfieldElement) => ({
    value: f.value,
    position: f.position,
  }));
  expect(saved.value).toContain(
    String.raw`x=1\\ \begin{alignedat}{2} & \iff y=2 &  & \qquad\text{use }z`
  );
  await field.evaluate((f: MathfieldElement, step) => {
    f.value = '';
    f.value = step.value;
    f.position = step.position;
  }, saved);
  await page.keyboard.press('Backspace');
  expect(await field.evaluate((f: MathfieldElement) => f.value)).toBe(source);
});

test('public row insertion always records history even with an extra argument', async ({
  page,
}) => {
  const result = await page
    .locator('#mf-1')
    .evaluate((f: MathfieldElement, s) => {
      f.value = s;
      f.position = 2;
      const insert = () => f.executeCommand(['addRowAfter', false] as any);
      f.addEventListener('beforeinput', (e) => e.preventDefault(), {
        once: true,
      });
      insert();
      const veto = f.value;
      insert();
      const added = f.value;
      f.executeCommand('undo');
      const undo = f.value;
      f.executeCommand('redo');
      return { veto, added, undo, redo: f.value };
    }, matrix);
  expect(result.veto).toBe(matrix);
  expect(result.added).toContain('placeholder');
  expect(result.undo).toBe(matrix);
  expect(result.redo).toBe(result.added);
});

test('invalid continuation options cannot enable multiline editing', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  const values = await field.evaluate((f: MathfieldElement) => {
    const values = [true, false, 'auto', null, 1, {}, 'false'].map((value) => {
      f.experimentalRowContinuation = value as any;
      return f.experimentalRowContinuation;
    });
    f.value = 'x+1';
    f.position = f.lastOffset;
    return values;
  });
  await page.keyboard.press('Enter');
  expect(await field.evaluate((f: MathfieldElement) => f.value)).toBe('x+1');
  expect(values).toEqual([true, false, 'auto', false, false, false, false]);
});

test('disabled row editing preserves matrix commands on selections', async ({
  page,
}) => {
  for (const command of ['addRowAfter', 'addRowBefore', 'removeRow'] as const) {
    const value = await page
      .locator('#mf-1')
      .evaluate((f: MathfieldElement, cmd) => {
        f.experimentalRowContinuation = false;
        f.value = String.raw`\begin{pmatrix}12&3\\4&5\end{pmatrix}`;
        f.selection = { ranges: [[1, 2]] };
        f.executeCommand(cmd);
        return f.value;
      }, command);
    expect(value).toContain(
      command === 'removeRow' ? '{pmatrix}4 & 5' : '\\placeholder{}'
    );
  }
});

test('disabled row editing preserves native Tab across nested empty text', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  await field.evaluate((f: MathfieldElement) => {
    f.experimentalRowContinuation = false;
    f.value = String.raw`x+\frac{a\text{}b}{c}`;
    f.position = 0;
  });
  await page.keyboard.press('Tab');
  expect(
    await field.evaluate((f: MathfieldElement) => [f.position, f.mode])
  ).toEqual([8, 'math']);
});

test('auto mode leaves bare signs and incomplete chains to native Enter', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  for (const s of ['=', '<', '\\iff', 'x=y=']) {
    await field.evaluate((f: MathfieldElement, v) => {
      f.value = v;
      f.position = f.lastOffset;
    }, s);
    await page.keyboard.press('Enter');
    expect(await field.evaluate((f: MathfieldElement) => f.value)).toBe(s);
  }
});

test('one-row matrices have one operation and Shift+Enter stays there', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  for (const s of [
    String.raw`\begin{pmatrix}1&2\end{pmatrix}`,
    String.raw`\left(\begin{array}{r|r}1&2\end{array}\right)`,
  ]) {
    await field.evaluate((f: MathfieldElement, v) => {
      f.value = v;
      f.position = v.startsWith('\\left') ? 3 : 2;
    }, s);
    const read = () =>
      field.evaluate((f: MathfieldElement) => [f.value, f.position]);
    const original = await read();
    await page.keyboard.press('Control+Alt+KeyM');
    const opened = await read();
    await page.keyboard.press('Control+z');
    expect(await read()).toEqual(original);
    await page.keyboard.press('Control+Shift+z');
    expect(await read()).toEqual(opened);
    await page.keyboard.type('R');
    const before = await read();
    expect(before[0]).toContain(String.raw`\qquad\begin{array}{l}R\end{array}`);
    await page.keyboard.press('Shift+Enter');
    expect(await read()).toEqual(before);
    await page.keyboard.press('Control+Alt+KeyM');
    expect(await field.evaluate((f: MathfieldElement) => f.position)).toBe(
      s.startsWith('\\left') ? 3 : 2
    );
  }
});

test('converted aligned matrices preserve the column across the layout boundary', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  await field.evaluate((f: MathfieldElement, s) => {
    f.value = String.raw`\begin{alignedat}{1}${s}&=${s}\end{alignedat}`;
    f.position = 11;
  }, matrix);
  await page.keyboard.press('Enter');
  await expect(field.locator('.ML__leading-row')).toHaveCount(2);
  await field.evaluate((f: MathfieldElement) => {
    f.position = 9;
  });
  await page.keyboard.press('ArrowDown');
  expect(await field.evaluate((f: MathfieldElement) => f.position)).toBe(18);
  await page.keyboard.press('ArrowUp');
  expect(await field.evaluate((f: MathfieldElement) => f.position)).toBe(9);
});

test('distributed operands align with the initial expression after a fresh import', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  const source = String.raw`\begin{alignedat}{2}x=1 & \iff & y & =2\\  & \iff & z & =3\end{alignedat}`;
  await field.evaluate((f: MathfieldElement, s) => {
    f.value = s;
    f.position = 5;
  }, source);
  await page.keyboard.press('Enter');
  await expect(field.locator('.ML__leading-row')).toHaveCount(2);
  const delta = await field.evaluate(async (f: MathfieldElement) => {
    await document.fonts.ready;
    const glyphs = Array.from(
      f.shadowRoot!.querySelectorAll('.ML__latex span')
    );
    const left = (letter: string) =>
      glyphs
        .find((e) => !e.children.length && e.textContent === letter)!
        .getBoundingClientRect().left;
    return Math.abs(left('x') - left('y'));
  });
  expect(delta).toBeLessThan(2);
  await field.evaluate((f: MathfieldElement) => {
    const saved = f.value,
      position = f.position;
    f.value = '';
    f.value = saved;
    f.position = position;
  });
  await page.keyboard.press('Backspace');
  expect(await field.evaluate((f: MathfieldElement) => f.value)).toBe(source);
});

test('a trailing comment does not supply a missing distributed operand', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  await field.evaluate((f: MathfieldElement) => {
    f.value = String.raw`\begin{alignedat}{2}x=1&\iff&&\qquad\text{note}\end{alignedat}`;
    f.position = 5;
  });
  await page.keyboard.press('Enter');
  expect(await field.evaluate((f: MathfieldElement) => f.value)).not.toContain(
    'gathered'
  );
});

test('explicit alignedat stacks retain structural commands with automatic keys off', async ({
  page,
}) => {
  const result = await page.locator('#mf-1').evaluate((f: MathfieldElement) => {
    f.experimentalRowContinuation = false;
    f.value = String.raw`\begin{array}{l}\begin{alignedat}{1}x&=1\end{alignedat}\\y=2\end{array}`;
    f.position = f.lastOffset - 1;
    const before = [f.value, f.position];
    f.executeCommand('addRowAfter');
    const added = f.value;
    f.executeCommand('undo');
    return { before, added, undo: [f.value, f.position] };
  });
  expect(result.added).not.toContain('placeholder');
  expect(result.added).not.toBe(result.before[0]);
  expect(result.undo).toEqual(result.before);
});

test('importing before enabling row keys preserves explicit text stops and comments', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  await field.evaluate((f: MathfieldElement) => {
    f.experimentalRowContinuation = false;
    f.value = String.raw`\begin{alignedat}{2}x&=\frac{\text{}}{\text{}}&&\qquad\text{}\end{alignedat}`;
    f.experimentalRowContinuation = true;
    f.position = 4;
  });
  await page.keyboard.press('Tab');
  expect(
    await field.evaluate((f: MathfieldElement) => [f.mode, f.position])
  ).toEqual(['text', 6]);
  await page.keyboard.press('Tab');
  expect(
    await field.evaluate((f: MathfieldElement) => [f.mode, f.position])
  ).toEqual(['text', 8]);
  await page.keyboard.press('Shift+Tab');
  expect(
    await field.evaluate((f: MathfieldElement) => [f.mode, f.position])
  ).toEqual(['text', 6]);
});
test('one-sided supported operators continue, then align when the left side is added', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  for (const op of ['=', '<', '\\approx', '\\iff', '\\implies']) {
    for (const source of ['x' + op, op + '1']) {
      await field.evaluate((f: MathfieldElement, s) => {
        f.value = s;
        f.position = f.lastOffset;
      }, source);
      await page.keyboard.press('Enter');
      const value = await field.evaluate((f: MathfieldElement) => f.value);
      expect(value).toContain('& ' + op + '\\end{alignedat}');
      if (source === '=1') {
        await page.keyboard.press('ArrowUp');
        await page.keyboard.press('Home');
        await page.keyboard.type('abc');
        expect(
          await field.evaluate((f: MathfieldElement) => f.value)
        ).toContain('abc & =1');
        const signs = await field.evaluate(glyphs, '=');
        expect(signs).toHaveLength(2);
        expect(Math.abs(signs[0].x - signs[1].x)).toBeLessThan(2);
      }
    }
  }
});

async function glyphs(f: MathfieldElement, letters: string) {
  await document.fonts.ready;
  await new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(resolve))
  );
  const walker = document.createTreeWalker(
    f.shadowRoot!.querySelector('.ML__latex')!,
    NodeFilter.SHOW_TEXT
  );
  const result: { char: string; x: number; right: number; y: number }[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent ?? '';
    for (let i = 0; i < text.length; i++) {
      if (!letters.includes(text[i])) continue;
      const range = document.createRange();
      range.setStart(node, i);
      range.setEnd(node, i + 1);
      const rect = range.getBoundingClientRect();
      if (rect.width)
        result.push({ char: text[i], x: rect.x, right: rect.right, y: rect.y });
    }
  }
  return result;
}

test('writing the next logical step keeps earlier inner signs in place', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  await page.keyboard.type('2x+3=7iff2x=7-3');
  for (const key of ['Enter', 'Tab', '4', 'Enter', 'Enter', 'x', '='])
    await page.keyboard.press(key);
  const before = await field.evaluate(glyphs, '=');
  expect(before).toHaveLength(4);
  await page.keyboard.press('2');
  const after = await field.evaluate(glyphs, '=');
  expect(after).toHaveLength(4);
  for (const [i, g] of before.entries())
    expect(Math.abs(after[i].x - g.x)).toBeLessThan(2);
});

test('each matrix owns an operation block even when typing a following step', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  const read = () => field.evaluate((f: MathfieldElement) => f.value);
  await field.evaluate((f: MathfieldElement, s) => {
    f.value = s;
    f.position = 2;
  }, matrix);
  await page.keyboard.press('Control+Alt+m');
  await page.keyboard.type('f');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('g');
  await page.keyboard.press('Control+Alt+m');
  expect(await field.evaluate((f: MathfieldElement) => f.position)).toBe(6);
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
  const offsets = async () => {
    const marks = await field.evaluate(glyphs, '13fg');
    const y = (s: string) => marks.find((m) => m.char === s)!.y;
    return [y('1') - y('f'), y('3') - y('g')];
  };
  const initial = await offsets();
  for (const c of 'iff') {
    await page.keyboard.press(c);
    const current = await offsets();
    for (const [i, v] of initial.entries())
      expect(Math.abs(current[i] - v)).toBeLessThan(1);
  }
  expect(await read()).toContain('g\\end{array}\\iff');
  await field.evaluate((f: MathfieldElement, s) => {
    f.insert(s);
    f.position = f.lastOffset - 1;
  }, matrix);
  await page.keyboard.press('Control+Alt+m');
  await page.keyboard.type('h');
  const both = await read();
  expect(both).toMatch(/f.*g.*iff.*pmatrix.*qquad.*h/);
  await field.evaluate((f: MathfieldElement, s) => {
    f.value = s;
    f.position = 2;
  }, both);
  await page.keyboard.press('Control+Alt+m');
  await page.keyboard.type('a');
  expect(await read()).toMatch(/fa.*g.*iff.*pmatrix.*h/);
  await page.keyboard.press('Control+Alt+m');
  expect(await field.evaluate((f: MathfieldElement) => f.position)).toBe(2);
});

test('annotate the first matrix in an existing chain and return to the exact cell offset', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  await field.evaluate((f: MathfieldElement, s) => {
    f.value = s.replace('1', '123') + '\\sim' + s;
    f.position = 3;
  }, matrix);
  await page.keyboard.press('Control+Alt+m');
  await page.keyboard.type('f');
  await page.keyboard.press('Control+Alt+m');
  expect(await field.evaluate((f: MathfieldElement) => f.position)).toBe(3);
  expect(await field.evaluate((f: MathfieldElement) => f.value)).toContain(
    '\\qquad\\begin{array}{l}f'
  );
});

test('matrix menu keeps the active item when releasing Alt', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  await field.evaluate((f: MathfieldElement, s) => {
    f.value = s;
    f.position = 3;
  }, augmented);
  await field.evaluate(waitForArrayRender);
  await page.keyboard.down('Alt');
  await page.keyboard.press('Space');
  const menu = field.getByRole('menu').first();
  await expect(menu).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.up('Alt');
  await field.evaluate(waitForArrayRender);
  await page.keyboard.press('ArrowDown');
  await expect(menu.locator('li.active')).toHaveText(/Add Row After/i, {
    timeout: 1500,
  });
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
});

for (const key of ['Enter', 'NumpadEnter']) {
  test(`${key} continues an expression followed by a logical step`, async ({
    page,
  }) => {
    const field = page.locator('#mf-1');
    const read = () =>
      field.evaluate((f: MathfieldElement) => [f.value, f.position] as const);
    await page.keyboard.type('2x+3iff2x=7-3');
    const before = await read();
    expect(before[0]).toBe('2x+3\\iff2x=7-3');
    await page.keyboard.press(key);
    const after = await read();
    expect(after[0]).toBe(
      String.raw`\begin{alignedat}{1}2x+3 & \iff2x=7-3\\  & \iff\end{alignedat}`
    );
    await page.keyboard.press('Control+z');
    expect(await read()).toEqual(before);
    await page.keyboard.press('Control+Shift+z');
    expect(await read()).toEqual(after);
    await page.keyboard.press('Tab');
    expect((await read())[0]).toMatch(/& =\\end/);
  });
}

test('NumpadEnter respects bindings and disabled continuation', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  await page.keyboard.type('x=1');
  await field.evaluate((f: MathfieldElement) => {
    f.experimentalRowContinuation = false;
  });
  await page.keyboard.press('NumpadEnter');
  expect(await field.evaluate((f: MathfieldElement) => f.value)).toBe('x=1');
  await field.evaluate((f: MathfieldElement) => {
    f.experimentalRowContinuation = 'auto';
    f.keybindings = [{ key: '[NumpadEnter]', command: 'moveToMathfieldStart' }];
  });
  await page.keyboard.press('NumpadEnter');
  expect(
    await field.evaluate((f: MathfieldElement) => [f.value, f.position])
  ).toEqual(['x=1', 0]);
});

test('logical connectors accept terms on either side but reject unfinished operands and gaps', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  for (const [source, eligible] of [
    ['A\\iff B', true],
    ['x=1\\implies y+2', true],
    ['x+\\iff y=1', false],
    ['A\\iff B+', false],
    ['A\\iff\\iff B', false],
  ] as const) {
    await field.evaluate((f: MathfieldElement, s) => {
      f.value = s;
      f.position = f.lastOffset;
    }, source);
    await page.keyboard.press('Enter');
    expect(
      await field.evaluate((f: MathfieldElement) =>
        f.value.includes('alignedat')
      ),
      source
    ).toBe(eligible);
  }
});

test('systems balance the connector before and after continuation', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  await field.evaluate((f: MathfieldElement, s) => {
    f.value = s + '\\iff' + s;
    f.position = f.lastOffset;
  }, system);
  for (const step of ['initial', 'Enter', 'Control+z', 'Control+Shift+z']) {
    if (step !== 'initial') await page.keyboard.press(step);
    const gaps = await field.evaluate(async (f: MathfieldElement) => {
      await document.fonts.ready;
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve))
      );
      const all = [...f.shadowRoot!.querySelectorAll('span')];
      const arrow = all
        .find((e) => e.textContent === '⟺' && !e.children.length)!
        .getBoundingClientRect();
      const brace = all
        .filter((e) => e.textContent === '{' && !e.children.length)[1]
        .getBoundingClientRect();
      const lhs = f
        .shadowRoot!.querySelector(
          '.ML__mtable:not(:has(.ML__mtable)) > .col-align-l'
        )!
        .getBoundingClientRect();
      return [
        arrow.left - lhs.right,
        brace.left - arrow.right,
        parseFloat(getComputedStyle(f).fontSize),
      ];
    });
    expect(Math.abs(gaps[0] - gaps[1]), step).toBeLessThan(gaps[2] * 0.16);
  }
});

test('matrix operations sit beside the delimiter without extra column padding', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  await field.evaluate(
    (f: MathfieldElement, s) => {
      f.value = s;
      f.position = 3;
    },
    augmented + '\\sim' + augmented
  );
  await page.keyboard.press('Control+Alt+m');
  await page.keyboard.type('qsdf');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('g');
  await page.keyboard.press('Control+Alt+m');
  const source = await field.evaluate((f: MathfieldElement) => f.value);
  for (const step of ['initial', 'import', 'Enter']) {
    if (step === 'import')
      await field.evaluate((f: MathfieldElement, s) => {
        f.value = '';
        f.value = s;
        f.position = f.lastOffset;
      }, source);
    if (step === 'Enter') await page.keyboard.press(step);
    const gaps = await field.evaluate(async (f: MathfieldElement) => {
      await document.fonts.ready;
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve))
      );
      const root = f.shadowRoot!;
      const close = root.querySelector('.ML__close')!.getBoundingClientRect();
      const ops = [...root.querySelectorAll('.col-align-l')]
        .find((e) => e.textContent?.startsWith('qsdf'))!
        .getBoundingClientRect();
      const sign = [...root.querySelectorAll('span')]
        .find((e) => e.textContent === '∼' && !e.children.length)!
        .getBoundingClientRect();
      const em = parseFloat(getComputedStyle(f).fontSize);
      return [(ops.left - close.right) / em, (sign.left - ops.right) / em];
    });
    expect(gaps[0], step).toBeGreaterThan(0.25);
    expect(gaps[0], step).toBeLessThan(0.8);
    expect(gaps[1], step).toBeLessThan(0.5);
  }
});

test('opening a menu during initial focus keeps keyboard navigation in the menu', async ({
  page,
}) => {
  const field = page.locator('#mf-2');
  await field.evaluate((f: MathfieldElement) => {
    f.shadowRoot!.querySelector<HTMLElement>('[role=textbox]')!.focus();
    f.executeCommand('toggleContextMenu');
  });
  const menu = field.getByRole('menu').first();
  await expect(menu).toBeVisible();
  // Wait for the delayed handoff from the host to the keyboard sink.
  await page.waitForTimeout(100);
  await page.keyboard.press('ArrowDown');
  await expect(menu.locator('li.active')).toHaveCount(1, { timeout: 1000 });
  await page.keyboard.press('Escape');
  await expect(field.getByRole('textbox')).toBeFocused();
});

test('a queued resize only dismisses a menu that was already open', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  await field.evaluate((f: MathfieldElement) => {
    window.dispatchEvent(new Event('resize'));
    f.shadowRoot!.querySelector('[part=content]')!.dispatchEvent(
      new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: 110,
        clientY: 100,
      })
    );
  });
  await field.evaluate(waitForArrayRender);
  const menu = field.getByRole('menu').first();
  await expect(menu).toBeVisible({ timeout: 1000 });
  await page.evaluate(() => window.dispatchEvent(new Event('resize')));
  await expect(menu).toBeHidden();
});

test('leading operands stay aligned while the math fonts are pending', async ({
  page,
}) => {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/*.woff2', async (route) => {
    await pending;
    await route.continue();
  });
  const field = page.locator('#mf-1');
  const spread = () =>
    field.evaluate(async (f: MathfieldElement) => {
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve))
      );
      const columns = [
        ...f.shadowRoot!.querySelectorAll('.ML__mtable:not(:has(.ML__mtable))'),
      ].map((e) => e.getBoundingClientRect().left);
      return [columns.length, Math.max(...columns) - Math.min(...columns)];
    });
  try {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await field.evaluate(
      (f: MathfieldElement, s) => {
        f.value = s;
      },
      String.raw`\begin{gathered}${system}\\\begin{alignedat}{1}&\iff${system}\\&\iff${system}\end{alignedat}\end{gathered}`
    );
    const [count, delta] = await spread();
    expect(count).toBe(3);
    expect(delta).toBeLessThan(2);
  } finally {
    release();
  }
  await page.waitForFunction(
    () =>
      document.fonts.check('16px KaTeX_Main') &&
      [...document.fonts].some(
        (font) => font.family === 'KaTeX_Main' && font.status === 'loaded'
      )
  );
  expect((await spread())[1]).toBeLessThan(2);
});

test('right-clicking either field control opens the context menu without toggling the keyboard', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  await page.keyboard.type('x+y=30');
  for (const part of ['virtual-keyboard-toggle', 'menu-toggle']) {
    await field.locator('[part=' + part + ']').click({ button: 'right' });
    await expect(field.getByRole('menu').first()).toBeVisible({
      timeout: 1500,
    });
    expect(await page.evaluate(() => window.mathVirtualKeyboard.visible)).toBe(
      false
    );
    await page.keyboard.press('Escape');
    await expect(field.getByRole('menu')).toHaveCount(0);
    expect(await field.evaluate((f: MathfieldElement) => f.value)).toBe(
      'x+y=30'
    );
  }
});

test('Ctrl+Home fills a missing first operand and keeps the signs aligned', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  const read = () =>
    field.evaluate((f: MathfieldElement) => [f.value, f.position]);
  await page.keyboard.type('=3');
  await page.keyboard.press('Enter');
  await page.keyboard.type('5');
  await page.keyboard.press('Control+Home');
  const before = await read();
  await page.keyboard.type('abc');
  const after = await read();
  expect(after[0]).toBe(
    String.raw`\begin{alignedat}{1}abc & =3\\  & =5\end{alignedat}`
  );
  const signs = await field.evaluate(glyphs, '=');
  expect(signs).toHaveLength(2);
  expect(Math.abs(signs[0].x - signs[1].x)).toBeLessThan(2);
  await page.keyboard.press('Control+z');
  expect(await read()).toEqual(before);
  await page.keyboard.press('Control+y');
  expect(await read()).toEqual(after);
  await page.keyboard.press('Control+Home');
  expect((await read())[1]).toBe(0);
});

test('Ctrl+Home remains global for disabled, mixed or unrelated content', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  const rows = String.raw`\begin{alignedat}{1}&=3\\&=5\end{alignedat}`;
  for (const [source, enabled] of [
    [rows, false],
    [rows + '+x', true],
    [String.raw`\begin{alignedat}{1}&3\\&5\end{alignedat}`, true],
  ] as const) {
    await field.evaluate(
      (f: MathfieldElement, [value, option]) => {
        f.experimentalRowContinuation = option;
        f.value = value;
        f.position = f.lastOffset;
      },
      [source, enabled] as const
    );
    await page.keyboard.press('Control+Home');
    expect(await field.evaluate((f: MathfieldElement) => f.position)).toBe(0);
  }
});

test('Enter continues the same logical step after typing or completing a predicate with Tab', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  const read = () =>
    field.evaluate((f: MathfieldElement) => ({
      latex: f.value,
      selection: f.selection,
    }));
  for (const route of ['typed', 'Tab', 'import', 'comment']) {
    await field.evaluate((f: MathfieldElement, imported) => {
      f.value = imported
        ? String.raw`\begin{alignedat}{2}x=1&\iff y&&<4\\&\iff x&&<3\end{alignedat}`
        : 'x=1\\iff y<4';
      f.position = f.lastOffset;
    }, route === 'import');
    if (route === 'import') await page.keyboard.press('ArrowLeft');
    if (route !== 'import') {
      await page.keyboard.press('Enter');
      await page.keyboard.type('x');
      if (route === 'typed') await page.keyboard.type('<');
      else await page.keyboard.press('Tab');
      await page.keyboard.type('3');
      if (route === 'comment') {
        await page.keyboard.press('Control+Alt+m');
        await page.keyboard.type('note');
      }
    }
    const before = await read();
    await page.keyboard.press('Enter');
    const after = await read();
    expect(after.latex.match(/\\iff/g), route).toHaveLength(3);
    expect(after.latex.match(/</g), route).toHaveLength(2);
    if (route === 'comment') expect(after.latex).toContain('note');
    const arrows = await field.evaluate(glyphs, '⟺');
    expect(arrows).toHaveLength(3);
    expect(Math.abs(arrows[2].x - arrows[0].x)).toBeLessThan(2);
    await page.keyboard.press('Control+z');
    expect(await read()).toEqual(before);
    await page.keyboard.press('Control+y');
    expect(await read()).toEqual(after);
    if (route === 'Tab') {
      await page.keyboard.press('Backspace');
      await page.keyboard.press('Backspace');
      expect(await read()).toEqual(before);
      await page.keyboard.press('Enter');
    }
    await page.keyboard.press('Tab');
    expect((await read()).latex.match(/</g)).toHaveLength(3);
  }
});

test('automatic width keeps both comments visible across leading layout changes', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  const source = String.raw`\begin{alignedat}{3}x=1 & \iff & y & =2 &  & \qquad\text{Inicio}\\  & \iff & z & =3 &  & \qquad\text{Final}\end{alignedat}`;
  const visible = async () => {
    const letters = await field.evaluate(glyphs, 'InicioFinal');
    const bounds = await field.evaluate((f: MathfieldElement) => {
      const { left, right } = f
        .shadowRoot!.querySelector('.ML__content')!
        .getBoundingClientRect();
      return { left, right };
    });
    expect(letters.map((x) => x.char).join('')).toBe('InicioFinal');
    for (const letter of letters) {
      expect(letter.x).toBeGreaterThanOrEqual(bounds.left - 1);
      expect(letter.right).toBeLessThanOrEqual(bounds.right + 1);
    }
  };
  for (const size of [16, 28]) {
    await field.evaluate(
      (f: MathfieldElement, args) => {
        f.style.fontSize = args.size + 'px';
        f.value = args.source;
        f.position = 4;
        f.focus();
      },
      { source, size }
    );
    await expect(field.getByRole('textbox')).toBeFocused();
    await visible();
    await page.keyboard.press('Enter');
    const leading = await field.evaluate((f: MathfieldElement) => f.value);
    expect(leading).toContain('gathered');
    await visible();
    for (const key of ['Control+z', 'Control+y', 'Backspace']) {
      await page.keyboard.press(key);
      await visible();
    }
    expect(
      await field.evaluate((f: MathfieldElement) => f.value)
    ).not.toContain('gathered');
    await field.evaluate((f: MathfieldElement, value) => {
      f.value = value;
    }, leading);
    await visible();
  }
});

test('a standalone logical connector has balanced spacing across aligned pairs', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  for (const command of ['\\iff', '\\implies']) {
    await field.evaluate((f: MathfieldElement, op) => {
      f.value = String.raw`\begin{alignedat}{3}x=1 & ${op} & y & =2 &  & \qquad\text{Inicio}\\  & ${op} & z & =3 &  & \qquad\text{Final}\end{alignedat}`;
      f.position = 4;
    }, command);
    const before = await field.evaluate((f: MathfieldElement) => f.value);
    const check = async () => {
      const marks = await field.evaluate(glyphs, '1⟺⟹y');
      const one = marks.find((g) => g.char === '1')!;
      const sign = marks.find((g) => g.char === '⟺' || g.char === '⟹')!;
      const y = marks.find((g) => g.char === 'y')!;
      expect(Math.abs(sign.x - one.right - (y.x - sign.right))).toBeLessThan(2);
    };
    await check();
    await page.keyboard.press('Enter');
    const marks = await field.evaluate(glyphs, 'xy');
    expect(Math.abs(marks[0].x - marks[1].x)).toBeLessThan(2);
    await page.keyboard.press('Backspace');
    expect(await field.evaluate((f: MathfieldElement) => f.value)).toBe(before);
    await check();
  }
});

test('double quotes respect custom bindings and keep inserted text literal', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  await field.evaluate((f: MathfieldElement) => {
    f.keybindings = [{ key: 'shift+[Quote]', command: 'moveToMathfieldStart' }];
    f.value = '123';
    f.position = f.lastOffset;
  });
  await page.keyboard.press('Shift+Quote');
  expect(
    await field.evaluate((f: MathfieldElement) => [f.value, f.position, f.mode])
  ).toEqual(['123', 0, 'math']);
  await field.evaluate((f: MathfieldElement) =>
    f.executeCommand(['switchMode', 'text'])
  );
  await page.keyboard.insertText('"abc"');
  expect(await field.evaluate((f: MathfieldElement) => f.mode)).toBe('text');
  expect(await field.evaluate((f: MathfieldElement) => f.value)).toContain(
    'textquotedbl'
  );
});
