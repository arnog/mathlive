import type { MathfieldElement } from '../../src/public/mathfield-element';

import { test, expect } from '@playwright/test';

test('max-matrix-rows attribute', async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');

  const testLatex = String.raw`\begin{bmatrix} a & b & c & d & e & f & g & h & i & j & k \\ l & m & n & o & p & q & r & s & t & u & v \end{bmatrix}`;

  await page
    .locator('#mf-1')
    .evaluate(
      (e: MathfieldElement, latex: string) => (e.value = latex),
      testLatex
    );

  await page
    .locator('#mf-6')
    .evaluate(
      (e: MathfieldElement, latex: string) => (e.value = latex),
      testLatex
    );

  // check latex (default #mf-1 should wrap after 10 columns, #mf-6 with max-matrix-cols=11 should not wrap)
  expect(
    await page.locator('#mf-1').evaluate((e: MathfieldElement) => e.getValue('latex-expanded'))
  ).toBe("\\begin{bmatrix}a & b & c & d & e & f & g & h & i & j\\\\ k & \\placeholder{} & \\placeholder{} & \\placeholder{} & \\placeholder{} & \\placeholder{} & \\placeholder{} & \\placeholder{} & \\placeholder{} & \\placeholder{}\\\\ l & m & n & o & p & q & r & s & t & u\\\\ v & \\placeholder{} & \\placeholder{} & \\placeholder{} & \\placeholder{} & \\placeholder{} & \\placeholder{} & \\placeholder{} & \\placeholder{} & \\placeholder{}\\end{bmatrix}");

  expect(
    await page.locator('#mf-6').evaluate((e: MathfieldElement) => e.getValue('latex-expanded'))
  ).toBe("\\begin{bmatrix}a & b & c & d & e & f & g & h & i & j & k\\\\ l & m & n & o & p & q & r & s & t & u & v\\end{bmatrix}");
});

for (const command of ['addColumnBefore', 'addColumnAfter'] as const) {
  test(`${command} creates editable placeholders in each row (#2897)`, async ({
    page,
  }) => {
    await page.goto('/dist/playwright-test-page/');
    const field = page.locator('#mf-1');
    await field.focus();
    const original = String.raw`\begin{bmatrix}a & b\\ c & d\end{bmatrix}`;
    await field.evaluate(
      (mf: MathfieldElement, { original, command }) => {
        mf.value = original;
        mf.position = 2;
        mf.executeCommand(command);
      },
      { original, command }
    );
    const before = command === 'addColumnBefore';
    const expected = before
      ? String.raw`\begin{bmatrix}\placeholder{} & a & b\\ \placeholder{} & c & d\end{bmatrix}`
      : String.raw`\begin{bmatrix}a & \placeholder{} & b\\ c & \placeholder{} & d\end{bmatrix}`;
    const value = () => field.evaluate((mf: MathfieldElement) => mf.value);
    expect(await value()).toEqual(expected);
    await page.keyboard.press('7');
    expect(await value()).toEqual(expected.replace('\\placeholder{}', '7'));
  });
}
