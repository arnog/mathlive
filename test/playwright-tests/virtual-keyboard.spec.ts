import type { MathfieldElement } from '../../src/public/mathfield-element';
import type { VirtualKeyboard } from '../../src/virtual-keyboard/virtual-keyboard';

import { test, expect, Page } from '@playwright/test';

test('keycap IDs remain distinct across keyboard rebuilds (#3129)', async ({
  page,
}) => {
  await page.goto('/dist/playwright-test-page/');
  const result = await page.evaluate(() => {
    const keyboard = window.mathVirtualKeyboard as VirtualKeyboard;
    const now = Date.now;
    const random = Math.random;
    try {
      Date.now = () => 1234;
      Math.random = () => 0.5;
      const first = keyboard.registerKeycap({ insert: 'x' });
      const second = keyboard.registerKeycap({ insert: 'n' });
      const actions = [first, second].map(
        (id) => keyboard.getKeycap(id)?.insert
      );
      keyboard.resetKeycapRegistry();
      const third = keyboard.registerKeycap({ insert: 'y' });
      return {
        actions,
        stale: !!keyboard.getKeycap(first),
        count: new Set([first, second, third]).size,
      };
    } finally {
      Date.now = now;
      Math.random = random;
    }
  });
  expect(result).toEqual({ actions: ['x', 'n'], stale: false, count: 3 });
});

type KeycapIdentifier =
  | string
  | {
      label?: string;
      value?: string;
    };

const keycapLocator = (page: Page, identifier: KeycapIdentifier) => {
  const selectors: string[] = [];
  const scopedSelector = (sel: string) =>
    `.MLK__layer.is-visible ${sel}`;

  if (typeof identifier === 'string') {
    selectors.push(scopedSelector(`[aria-label="${identifier}"]`));
  } else {
    if (identifier.label)
      selectors.push(scopedSelector(`[aria-label="${identifier.label}"]`));
    if (identifier.value)
      selectors.push(
        scopedSelector(`[data-keycap-value="${identifier.value}"]`)
      );
  }

  if (selectors.length === 0)
    throw new Error('keycapLocator requires a label or value');

  return page.locator(selectors.join(', ')).first();
};

type KeypressOptions = {
  beforeKeyPress?: () => Promise<void>;
  afterKeyPress?: (identifier: KeycapIdentifier | string) => Promise<void>;
};

for (const { input, start, expected, mathml } of [
  {
    input: '2^3',
    start: 0,
    expected: '{2^2}^3',
    mathml: '<msup><msup><mn>2</mn><mn>2</mn></msup><mn>3</mn></msup>',
  },
  {
    input: 'a+2^3',
    start: 2,
    expected: 'a+{2^2}^3',
    mathml: '<msup><msup><mn>2</mn><mn>2</mn></msup><mn>3</mn></msup>',
  },
  {
    input: 'x_1^3',
    start: 0,
    expected: '{x^2}_1^3',
    mathml:
      '<msubsup><msup><mi>x</mi><mn>2</mn></msup><mn>1</mn><mn>3</mn></msubsup>',
  },
  {
    input: 'x_1',
    start: 0,
    expected: 'x_1^2',
    mathml: '<msubsup><mi>x</mi><mn>1</mn><mn>2</mn></msubsup>',
  },
]) {
  test(`squaring the base of ${input} round-trips its scripts`, async ({
    page,
  }) => {
    await page.goto('/dist/playwright-test-page/');
    const field = page.locator('#mf-1');
    await page.locator('.ML__virtual-keyboard-toggle').nth(0).click();
    await field.evaluate(
      (mfe: MathfieldElement, { input, start }) => {
        mfe.value = input;
        mfe.selection = { ranges: [[start, start + 1]] };
      },
      { input, start }
    );
    await keycapLocator(page, { value: '#@^2}' }).click();

    const result = await field.evaluate((mfe: MathfieldElement) => ({
      latex: mfe.value,
      mathml: mfe.getValue('math-ml'),
    }));
    expect(result.latex).toBe(expected);
    expect(result.mathml).toContain(mathml);

    const reloaded = await field.evaluate((mfe: MathfieldElement, latex) => {
      mfe.value = '';
      mfe.value = latex;
      return {
        latex: mfe.getValue('latex-expanded'),
        mathml: mfe.getValue('math-ml'),
      };
    }, result.latex);
    expect(reloaded).toEqual(result);
  });
}

test('virtual-keyboard-toggle visibility', async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');

  expect(
    await page.locator('.ML__virtual-keyboard-toggle').nth(0).isVisible()
  ).toBe(true);

  expect(
    await page.locator('.ML__virtual-keyboard-toggle').nth(1).isVisible()
  ).toBe(false);
});

async function virtualKeyboardSample1(
  page: Page,
  options?: KeypressOptions
) {
  const press = async (identifier: KeycapIdentifier | string) => {
    if (options?.beforeKeyPress) await options.beforeKeyPress();
    await keycapLocator(page, identifier).click();
    if (options?.afterKeyPress) await options.afterKeyPress(identifier);
    // Add small delay to simulate human timing
    await page.waitForTimeout(50);
  };

  await page.getByRole('toolbar').getByText('abc').click();
  await press('z');
  await page.getByRole('toolbar').getByText('123').click();
  await press('=');
  await press('1');
  await press({ label: '&divide;' });
  await press('2');

  return 'z=\\frac12';
}

async function virtualKeyboardSample2(
  page: Page,
  options?: KeypressOptions
) {
  const press = async (identifier: KeycapIdentifier | string) => {
    if (options?.beforeKeyPress) await options.beforeKeyPress();
    await keycapLocator(page, identifier).click();
    if (options?.afterKeyPress) await options.afterKeyPress(identifier);
    // Add small delay to simulate human timing
    await page.waitForTimeout(50);
  };

  await press('n');
  await press('=');
  await press('x');
  await press({ value: '#@^2}' });

  return 'n=x^2';
}

for (const [base, end] of [
  ['2', 1],
  ['12', 2],
  ['(x+1)', 5],
] as const) {
  test(`squaring the selected base ${base} preserves its superscript (#3099)`, async ({
    page,
  }) => {
    await page.goto('/dist/playwright-test-page/');
    const mf = page.locator('#mf-1');
    await page.locator('.ML__virtual-keyboard-toggle').nth(0).click();
    await mf.evaluate((mfe: MathfieldElement, value) => {
      mfe.value = value;
      mfe.focus();
    }, base);

    // Square once without a conflict, then square just the base again.
    for (const expected of [`${base}^2`, `{${base}^2}^2`]) {
      const selected = await mf.evaluate((mfe: MathfieldElement, end) => {
        mfe.selection = { ranges: [[0, end]] };
        return mfe.getValue(mfe.selection, 'latex');
      }, end);
      expect(selected).toBe(base);
      await keycapLocator(page, { value: '#@^2}' }).click();
      expect(await mf.evaluate((mfe: MathfieldElement) => mfe.getValue())).toBe(
        expected
      );
    }
    const reloaded = await mf.evaluate((mfe: MathfieldElement) => {
      const latex = mfe.getValue();
      mfe.value = '';
      mfe.value = latex;
      return mfe.getValue('latex-unstyled');
    });
    expect(reloaded).toBe(`{${base}^2}^2`);
  });
}

test('virtual keyboard with two math fields', async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');

  // toggle the virtual keyboard to visible and focus first math field
  await page.locator('.ML__virtual-keyboard-toggle').nth(0).click();

  // press some keyboard buttons
  const expectedResult1 = await virtualKeyboardSample1(page);

  // check resulting latex
  let latex = await page
    .locator('#mf-1')
    .evaluate((mfe: MathfieldElement) => mfe.value);
  expect(latex).toBe(expectedResult1);

  // click to focus next math field to make sure virtual keyboard updates focused math field
  await page.locator('#mf-2').click();

  // Wait for focus change
  await page.waitForTimeout(100);

  const expectedResult2 = await virtualKeyboardSample2(page);

  // check latex of second math field
  // make sure first math field is unchanged
  latex = await page
    .locator('#mf-2')
    .evaluate((mfe: MathfieldElement) => mfe.value);
  expect(latex).toBe(expectedResult2);

  // make sure first math field is unchanged
  latex = await page
    .locator('#mf-1')
    .evaluate((mfe: MathfieldElement) => mfe.value);
  expect(latex).toBe(expectedResult1);

  // make sure that when no mathfield is focused that the virtual keyboard is hidden
  await page.locator('#ta-2').click();
  await page
    .getByRole('toolbar')
    .getByText('123')
    .waitFor({ state: 'detached' });
});

test('math fields in iframe with virtual keyboard', async ({ page }) => {
  await page.goto('/dist/playwright-test-page/iframe_test.html');

  const frame = page.frame('mathlive-iframe');

  expect(frame).toBeTruthy();

  if (frame) {
    // toggle the virtual keyboard to visible and focus first math field
    await frame.locator('.ML__virtual-keyboard-toggle').nth(0).click();

    // Ensure the iframe mathfield has focus before sending VK commands
    await frame.locator('#mf-1').focus();
    await frame.waitForFunction(() => document.activeElement?.id === 'mf-1');

    // press some keyboard buttons (keyboard will be in main page)
    const expectedResult1 = await virtualKeyboardSample1(page);

    // check resulting latex
    let latex = await frame
      .locator('#mf-1')
      .evaluate((mfe: MathfieldElement) => mfe.value);
    expect(latex).toBe(expectedResult1);
  }
});

test('sandboxed iframe math field with virtual keyboard', async ({ page }) => {
  await page.goto('/dist/playwright-test-page/iframe_test.html');

  const frame = page.frame('mathlive-iframe-cross-origin');

  expect(frame).toBeTruthy();

  if (frame) {
    await frame.locator('#mf-1').evaluate((mfe: MathfieldElement) => {
      mfe.mathVirtualKeyboardPolicy = 'sandboxed';
    });

    await frame.locator('#mf-1').click();
    await frame.locator('.ML__virtual-keyboard-toggle').nth(0).click();
    await frame.locator('.MLK__layer.is-visible').waitFor();
    await frame.getByRole('toolbar').getByText('abc').click();
    await frame.locator('.MLK__layer.is-visible [aria-label="z"]').click();

    const latex = await frame
      .locator('#mf-1')
      .evaluate((mfe: MathfieldElement) => mfe.value);
    expect(latex).toBe('z');
  }
});

test('Switch layer by shift', async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');

  await page.evaluate(() => {
    const shift = {
      class: 'action font-glyph modifier',
      label: "<svg><use xlink:href='#svg-shift' /></svg>",
    };
    window.mathVirtualKeyboard.layouts = [
      {
        label: 'abc',
        layers: [
          {
            id: 'abc-lower',
            rows: [
              [
                {
                  ...shift,
                  command: ['switchKeyboardLayer', 'abc-upper'],
                },
                {
                  latex: 'a',
                },
              ],
            ],
          },
          {
            id: 'abc-upper',
            rows: [
              [
                {
                  ...shift,
                  command: ['switchKeyboardLayer', 'abc-lower'],
                },
                {
                  latex: 'A',
                },
              ],
            ],
          },
        ],
      },
    ];
  });

  await page.locator('.ML__virtual-keyboard-toggle').nth(0).click();
  const rowLocator = page.locator('.MLK__layer.is-visible .MLK__row');
  await rowLocator.locator('> :nth-child(1)').click(); // shift
  await rowLocator.locator('> :nth-child(2)').click(); // A
  await rowLocator.locator('> :nth-child(1)').click(); // shift
  await rowLocator.locator('> :nth-child(2)').click(); // a

  const latex = await page
    .locator('#mf-1')
    .evaluate((mfe: MathfieldElement) => mfe.value);
  expect(latex).toBe('Aa');
});
