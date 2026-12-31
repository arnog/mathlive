import type { MathfieldElement } from '../../src/public/mathfield-element';

import { test, expect } from '@playwright/test';

for (const { key, inside, outside, hidden, remaining } of [
  {
    key: 'Backspace',
    inside: 2,
    outside: 1,
    hidden: String.raw`x\left.2\right)y`,
    remaining: String.raw`\left.2\right)y`,
  },
  {
    key: 'Delete',
    inside: 3,
    outside: 4,
    hidden: String.raw`x\left(2\right.y`,
    remaining: String.raw`x\left(2\right.`,
  },
]) {
  test(`${key} can leave a group through an invisible delimiter`, async ({
    page,
  }) => {
    await page.goto('/dist/playwright-test-page/');
    const field = page.locator('#mf-1');
    await field.focus();
    await field.evaluate((mfe: MathfieldElement, position) => {
      mfe.value = String.raw`x\left(2\right)y`;
      mfe.position = position;
    }, inside);
    const readState = () =>
      field.evaluate((mfe: MathfieldElement) => ({
        value: mfe.value,
        position: mfe.position,
      }));

    await field.press(key);
    expect(await readState()).toEqual({ value: hidden, position: inside });

    await field.press(key);
    expect(await readState()).toEqual({ value: hidden, position: outside });

    await field.press(key);
    expect((await readState()).value).toBe(remaining);
  });
}

// #1691
test('right parenthesis first', async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');

  await page.locator('#mf-1').pressSequentially('1)', { delay: 50 });
  await page.locator('#mf-1').press('ArrowLeft');
  await page.locator('#mf-1').press('ArrowLeft');
  await page.locator('#mf-1').pressSequentially('(', { delay: 50 });

  // check that space bar navigated out of denominator of fraction
  const latex = await page
    .locator('#mf-1')
    .evaluate((mfe: MathfieldElement) => {
      return mfe.value;
    });

  expect(latex).toBe(String.raw`\left(1\right)`);
});

test('space accepts smart fence closing delimiter styling', async ({
  page,
}) => {
  await page.goto('/dist/playwright-test-page/');

  await page.locator('#mf-1').pressSequentially('cos(x', { delay: 50 });
  const hasGhostCloseBefore = await page
    .locator('#mf-1')
    .evaluate((mfe: MathfieldElement) =>
      Boolean(mfe.shadowRoot?.querySelector('.ML__smart-fence__close'))
    );

  await page.locator('#mf-1').press('Space');

  const hasGhostCloseAfter = await page
    .locator('#mf-1')
    .evaluate((mfe: MathfieldElement) =>
      Boolean(mfe.shadowRoot?.querySelector('.ML__smart-fence__close'))
    );

  expect(hasGhostCloseBefore).toBe(true);
  expect(hasGhostCloseAfter).toBe(false);

  // Verify the LaTeX value has a committed right delimiter
  const latex = await page
    .locator('#mf-1')
    .evaluate((mfe: MathfieldElement) => mfe.value);
  expect(latex).toBe(String.raw`\cos\left(x\right)`);
});

// #1375
test('curly brackes', async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');

  await page.locator('#mf-1').pressSequentially('{a}', { delay: 50 });

  let latex = await page.locator('#mf-1').evaluate((mfe: MathfieldElement) => {
    return mfe.value;
  });

  expect(latex).toBe(String.raw`\left\lbrace a\right\rbrace`);

  await page.locator('#mf-1').press('Backspace');
  await page.locator('#mf-1').press('Backspace');
  await page.locator('#mf-1').press('Backspace');

  latex = await page.locator('#mf-1').evaluate((mfe: MathfieldElement) => {
    return mfe.value;
  });

  expect(latex).toBe('');
});

// #1845
test('mixed closing delimiter', async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');

  await page.locator('#mf-1').press('Shift+|');
  await page.locator('#mf-1').pressSequentially('(1+2)', { delay: 50 });

  const latex = await page
    .locator('#mf-1')
    .evaluate((mfe: MathfieldElement) => {
      return mfe.value;
    });

  expect(latex).toBe(String.raw`\left|\left(1+2\right)\right|`);
});

// #1656 and #1742
test('editing and re-adding right delimiter', async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');

  await page.locator('#mf-1').pressSequentially('1+cos()y', { delay: 50 });
  await page.locator('#mf-1').press('ArrowLeft');
  await page.locator('#mf-1').press('Backspace');
  await page.locator('#mf-1').press('ArrowRight');
  await page.locator('#mf-1').press('ArrowRight');
  await page.locator('#mf-1').pressSequentially(')', { delay: 50 });

  const latex = await page
    .locator('#mf-1')
    .evaluate((mfe: MathfieldElement) => {
      return mfe.value;
    });

  expect(latex).toBe(String.raw`1+\cos\left(y\right)`);
});

// issue where deleting and replacing left paranthesis doesn't trigger update
test('editing and re-adding left delimiter', async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');

  await page.locator('#mf-1').pressSequentially('(1+2)', { delay: 50 });
  await page.locator('#mf-1').press('ArrowLeft');
  await page.locator('#mf-1').press('ArrowLeft');
  await page.locator('#mf-1').press('ArrowLeft');
  await page.locator('#mf-1').press('ArrowLeft');
  await page.locator('#mf-1').press('Backspace');
  await page.locator('#mf-1').pressSequentially('(', { delay: 50 });

  const latex = await page.locator('#mf-1\\.value').textContent();

  expect(latex).toBe(String.raw`\left(1+2\right)`);
});

test('deleting and re-adding left delimiter outside leftright atom', async ({
  page,
}) => {
  await page.goto('/dist/playwright-test-page/');

  await page.locator('#mf-1').pressSequentially('1+(2+3)+4', { delay: 50 });
  for (let i = 0; i < 6; i++) await page.locator('#mf-1').press('ArrowLeft');
  await page.locator('#mf-1').press('Backspace');
  for (let i = 0; i < 3; i++) await page.locator('#mf-1').press('ArrowLeft');
  await page.locator('#mf-1').pressSequentially('(', { delay: 50 });

  const latex = await page
    .locator('#mf-1')
    .evaluate((mfe: MathfieldElement) => {
      return mfe.value;
    });

  expect(latex).toBe(String.raw`\left(1+2+3\right)+4`);
});

test('deleting and re-adding left delimiter inside leftright atom', async ({
  page,
}) => {
  await page.goto('/dist/playwright-test-page/');

  await page.locator('#mf-1').pressSequentially('1+(2+3)+4', { delay: 50 });
  for (let i = 0; i < 6; i++) await page.locator('#mf-1').press('ArrowLeft');
  await page.locator('#mf-1').press('Backspace');
  await page.locator('#mf-1').press('ArrowRight');
  await page.locator('#mf-1').press('ArrowRight');
  await page.locator('#mf-1').pressSequentially('(', { delay: 50 });

  const latex = await page
    .locator('#mf-1')
    .evaluate((mfe: MathfieldElement) => {
      return mfe.value;
    });

  expect(latex).toBe(String.raw`1+2+\left(3\right)+4`);
});

test('deleting and re-adding right delimiter in place', async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');

  await page.locator('#mf-1').pressSequentially('1+(2+3)+4', { delay: 50 });
  await page.locator('#mf-1').press('ArrowLeft');
  await page.locator('#mf-1').press('ArrowLeft');
  await page.locator('#mf-1').press('Backspace');
  await page.locator('#mf-1').pressSequentially(')', { delay: 50 });

  const latex = await page
    .locator('#mf-1')
    .evaluate((mfe: MathfieldElement) => {
      return mfe.value;
    });

  expect(latex).toBe(String.raw`1+\left(2+3\right)+4`);
});

test('deleting and re-adding right delimiter outside leftright atom', async ({
  page,
}) => {
  await page.goto('/dist/playwright-test-page/');

  await page.locator('#mf-1').pressSequentially('1+(2+3)+4', { delay: 50 });
  await page.locator('#mf-1').press('ArrowLeft');
  await page.locator('#mf-1').press('ArrowLeft');
  await page.locator('#mf-1').press('Backspace');
  await page.locator('#mf-1').press('ArrowRight');
  await page.locator('#mf-1').press('ArrowRight');
  await page.locator('#mf-1').press('ArrowRight');
  await page.locator('#mf-1').pressSequentially(')', { delay: 50 });

  const latex = await page
    .locator('#mf-1')
    .evaluate((mfe: MathfieldElement) => {
      return mfe.value;
    });

  expect(latex).toBe(String.raw`1+\left(2+3+4\right)`);
});

test('deleting and re-adding right delimiter inside leftright atom', async ({
  page,
}) => {
  await page.goto('/dist/playwright-test-page/');

  await page.locator('#mf-1').pressSequentially('1+(2+3)+4', { delay: 50 });
  await page.locator('#mf-1').press('ArrowLeft');
  await page.locator('#mf-1').press('ArrowLeft');
  await page.locator('#mf-1').press('Backspace');
  await page.locator('#mf-1').press('ArrowLeft');
  await page.locator('#mf-1').press('ArrowLeft');
  await page.locator('#mf-1').pressSequentially(')', { delay: 50 });

  const latex = await page
    .locator('#mf-1')
    .evaluate((mfe: MathfieldElement) => {
      return mfe.value;
    });

  expect(latex).toBe(String.raw`1+\left(2\right)+4+3`);
});

// #2558
test('right parenthesis before left - caret position', async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');

  // Type the expression with right paren first
  await page.locator('#mf-1').pressSequentially('1+2*3+4)', { delay: 50 });

  // Move cursor back before '3'
  await page.locator('#mf-1').press('ArrowLeft'); // after 4
  await page.locator('#mf-1').press('ArrowLeft'); // after +
  await page.locator('#mf-1').press('ArrowLeft'); // after 3
  await page.locator('#mf-1').press('ArrowLeft'); // after *

  // Insert left paren - this should create \left(3+4\right)
  await page.locator('#mf-1').pressSequentially('(', { delay: 50 });

  // Get the LaTeX value
  const latex = await page
    .locator('#mf-1')
    .evaluate((mfe: MathfieldElement) => {
      return mfe.value;
    });

  expect(latex).toBe(String.raw`1+2\cdot\left(3+4\right)`);

  // Check caret position - it should be after the '(' and before '3'
  const position = await page
    .locator('#mf-1')
    .evaluate((mfe: MathfieldElement) => {
      return mfe.position;
    });

  // Position should be after the opening paren
  // The position index for '1+2*\left(|3+4\right)' where | is cursor
  expect(position).toBe(5);
});

test('preserves nested parentheses when setting a value', async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');

  const inputs = [
    { latex: String.raw`\sin(f(x))`, pairs: 2 },
    { latex: String.raw`\sin((x))`, pairs: 2 },
    { latex: String.raw`\sin(f(x)+g(y))`, pairs: 3 },
    { latex: String.raw`\sin(x)`, pairs: 1 },
  ];

  for (const smartFence of [true, false]) {
    for (const { latex, pairs } of inputs) {
      const result = await page.locator('#mf-1').evaluate(
        (mfe: MathfieldElement, { latex, smartFence }) => {
          mfe.smartFence = smartFence;
          mfe.setValue(latex);
          const mathml = new DOMParser().parseFromString(
            mfe.getValue('math-ml'),
            'application/xml'
          );
          const operators = [...mathml.querySelectorAll('mo')].map(
            (node) => node.textContent
          );
          return {
            expanded: mfe.getValue('latex-expanded'),
            opens: operators.filter((op) => op === '(').length,
            closes: operators.filter((op) => op === ')').length,
          };
        },
        { latex, smartFence }
      );
      expect(result.expanded).toBe(latex);
      expect(result.opens).toBe(pairs);
      expect(result.closes).toBe(pairs);
    }
  }
});

test('preserves nested parentheses in initial children', async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');

  const expanded = await page.evaluate(() => {
    const mfe = document.createElement('math-field') as MathfieldElement;
    mfe.textContent = String.raw`\sin(f(x))`;
    document.body.appendChild(mfe);
    return mfe.getValue('latex-expanded');
  });

  expect(expanded).toBe(String.raw`\sin(f(x))`);
});

// #3178: closing a fence from inside a fraction, root, superscript... must
// give the same result as leaving that structure first, with no stray fence.
const FENCES = [
  { open: '(', close: ')', l: '\\left(', r: '\\right)' },
  { open: '[', close: ']', l: '\\left\\lbrack', r: '\\right\\rbrack' },
  { open: '{', close: '}', l: '\\left\\lbrace', r: '\\right\\rbrace' },
  { open: '|', close: '|', l: '\\left|', r: '\\right|' },
];

const INSIDE = [
  {
    name: 'denominator',
    keys: ['2', '/', '3'],
    leave: 1,
    body: String.raw`\frac23`,
  },
  {
    name: 'numerator',
    keys: ['/', '2'],
    leave: 0,
    body: String.raw`\frac{2}{\placeholder{}}`,
  },
  {
    name: 'sqrt',
    keys: ['s', 'q', 'r', 't', '2'],
    leave: 1,
    body: String.raw`\sqrt2`,
  },
  { name: 'superscript', keys: ['x', '^', 'y'], leave: 1, body: 'x^{y}' },
  {
    name: 'nested fractions',
    keys: ['2', '/', '3', '/', '4'],
    leave: 2,
    body: String.raw`\frac{2}{\frac34}`,
  },
  {
    name: 'a fraction with its own fence',
    keys: ['2', '/', '(', '3'],
    leave: 1,
    // the inner fence is closed first, then the outer one
    inner: [')'],
    body: String.raw`\frac{2}{\left(3\right)}`,
  },
];

const press = async (page, keys: string[]) => {
  const mf = page.locator('#mf-1');
  for (const k of keys) {
    if (k === '|') await mf.press('Shift+Backslash');
    else if (k.length === 1) await mf.pressSequentially(k, { delay: 20 });
    else await mf.press(k);
  }
  return await mf.evaluate((mfe: MathfieldElement) => mfe.value);
};

for (const { open, close, l, r } of FENCES) {
  for (const { name, keys, leave, inner = [], body } of INSIDE) {
    test(`typing ${close} in ${name} closes ${open}`, async ({ page }) => {
      await page.goto('/dist/playwright-test-page/');
      const sep = open === '|' ? '' : '1,';
      const expected = `${l}${sep}${body}${r}`;
      const typed = [open, ...(sep ? ['1', ','] : []), ...keys, ...inner];

      expect(await press(page, [...typed, close])).toBe(expected);

      // same as leaving the structure first
      if (leave) {
        await page.reload();
        const out = Array<string>(leave).fill('ArrowRight');
        expect(await press(page, [...typed, ...out, close])).toBe(expected);
      }
    });
  }
}

test('closing a fence in a denominator is one undo step', async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');
  const before = await press(page, ['[', '1', ',', '2', '/', '3']);
  const after = await press(page, [']']);
  expect(after).toBe(String.raw`\left\lbrack1,\frac23\right\rbrack`);
  expect(await press(page, ['Control+z'])).toBe(before);
});

// An open fence typed over a placeholder takes the place of the placeholder.
// What follows it, for example its superscript, stays outside of the fence.
for (const { name, template, keys, expected } of [
  {
    name: 'the base of a superscript',
    template: '#@^{#?}',
    keys: ['(', 'x', '+', '1', 'Tab', '2'],
    expected: String.raw`\left(x+1\right)^2`,
  },
  {
    name: 'the base of a superscript, with a closing fence',
    template: '#@^{#?}',
    keys: ['(', 'x', '+', '1', ')', 'Tab', '2'],
    expected: String.raw`\left(x+1\right)^2`,
  },
  {
    name: 'the base of a superscript, with square brackets',
    template: '#@^{#?}',
    keys: ['[', 'x', '+', '1', 'Tab', '2'],
    expected: String.raw`\left\lbrack x+1\right\rbrack^2`,
  },
  {
    name: 'the base of a superscript, with nested fences',
    template: '#@^{#?}',
    keys: ['(', '(', 'x', 'Tab', '2'],
    expected: String.raw`\left(\left(x\right)\right)^2`,
  },
  {
    name: 'the base of a subscript',
    template: '#@_{#?}',
    keys: ['(', 'x', '+', '1', 'Tab', '2'],
    expected: String.raw`\left(x+1\right)_2`,
  },
  {
    name: 'the first term of a sum',
    template: '#?+y',
    keys: ['(', 'x'],
    expected: String.raw`\left(x\right)+y`,
  },
  {
    name: 'an absolute value',
    template: String.raw`\left|#?\right|`,
    keys: ['(', '2', '+', '3'],
    expected: String.raw`\left|\left(2+3\right)\right|`,
  },
  {
    name: 'an absolute value, with a closing fence',
    template: String.raw`\left|#?\right|`,
    keys: ['(', '2', '+', '3', ')'],
    expected: String.raw`\left|\left(2+3\right)\right|`,
  },
  {
    name: 'the base of a superscript in an absolute value',
    template: String.raw`\left|#?^2\right|`,
    keys: ['(', '2', '+', '3'],
    expected: String.raw`\left|\left(2+3\right)^2\right|`,
  },
  {
    name: 'an absolute value, with another one',
    template: String.raw`\left|#?\right|`,
    keys: ['Shift+Backslash', '2', 'Shift+Backslash'],
    expected: String.raw`\left|\left|2\right|\right|`,
  },
  {
    name: 'the argument of a function',
    template: 'f(#?)',
    keys: ['(', '2', '+', '3'],
    expected: String.raw`f(\left(2+3\right))`,
  },
  {
    name: 'the argument of a function, with a closing fence',
    template: 'f(#?)',
    keys: ['(', '2', '+', '3', ')'],
    expected: String.raw`f(\left(2+3\right))`,
  },
  {
    name: 'the first of two arguments',
    template: 'f(#?,#?)',
    keys: ['(', '2', '+', '3'],
    expected: String.raw`f(\left(2+3\right),\placeholder{})`,
  },
]) {
  test(`open fence typed over a placeholder: ${name}`, async ({ page }) => {
    await page.goto('/dist/playwright-test-page/');

    const field = page.locator('#mf-1');
    await field.focus();
    await field.evaluate((mfe: MathfieldElement, template) => {
      mfe.insert(template, { selectionMode: 'placeholder' });
    }, template);
    for (const key of keys) await field.press(key);

    expect(await field.evaluate((mfe: MathfieldElement) => mfe.value)).toBe(
      expected
    );
  });
}

test('open fence typed before existing content still encloses it', async ({
  page,
}) => {
  await page.goto('/dist/playwright-test-page/');

  const field = page.locator('#mf-1');
  await field.focus();
  await field.evaluate((mfe: MathfieldElement) => {
    mfe.value = 'x+1';
    mfe.position = 0;
  });
  await field.press('(');

  expect(await field.evaluate((mfe: MathfieldElement) => mfe.value)).toBe(
    String.raw`\left(x+1\right)`
  );
});

// A stand-alone right delim that already has a left delim doesn't match a fence
// typed inside, or before, the pair
for (const { value, position, keys, expected } of [
  {
    value: 'f()',
    position: 2,
    keys: '(2+3',
    expected: String.raw`f(\left(2+3\right))`,
  },
  {
    value: 'f(x)',
    position: 2,
    keys: '(',
    expected: String.raw`f(\left(x\right))`,
  },
  {
    value: 'f(x+1)+g(y)',
    position: 2,
    keys: '(',
    expected: String.raw`f(\left(x+1\right))+g(y)`,
  },
  {
    value: 'f(x+1)+g(y)',
    position: 1,
    keys: '(',
    expected: String.raw`f\left((x+1)+g(y)\right)`,
  },
  {
    value: '[0,1)',
    position: 1,
    keys: '(',
    expected: String.raw`[\left(0,1\right))`,
  },
  {
    value: 'x+1)',
    position: 0,
    keys: '(',
    expected: String.raw`\left(x+1\right)`,
  },
]) {
  test(`open fence typed in ${value} at ${position}`, async ({ page }) => {
    await page.goto('/dist/playwright-test-page/');

    const field = page.locator('#mf-1');
    await field.focus();
    await field.evaluate(
      (mfe: MathfieldElement, { value, position }) => {
        mfe.value = value;
        mfe.position = position;
      },
      { value, position }
    );
    for (const key of keys) await field.press(key);

    expect(await field.evaluate((mfe: MathfieldElement) => mfe.value)).toBe(
      expected
    );
  });
}

for (const { keys, expected } of [
  { keys: '|(2+3', expected: String.raw`\left|\left(2+3\right)\right|` },
  { keys: '|(2+3)|+1', expected: String.raw`\left|\left(2+3\right)\right|+1` },
  { keys: '|(2+3|+1', expected: String.raw`\left|\left(2+3\right)\right|+1` },
  {
    keys: '|((2+3|+1',
    expected: String.raw`\left|\left(\left(2+3\right)\right)\right|+1`,
  },
  { keys: '|x|+|y|', expected: String.raw`\left|x\right|+\left|y\right|` },
]) {
  test(`brackets in an absolute value: ${keys}`, async ({ page }) => {
    await page.goto('/dist/playwright-test-page/');

    const field = page.locator('#mf-1');
    await field.focus();
    for (const key of keys)
      await field.press(key === '|' ? 'Shift+Backslash' : key);

    expect(await field.evaluate((mfe: MathfieldElement) => mfe.value)).toBe(
      expected
    );
  });
}
