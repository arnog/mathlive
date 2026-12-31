import { test, expect } from '@playwright/test';

import type { MathfieldElement } from '../../src/public/mathfield-element';

// As in TeX, an `array` is centered on the math axis, like a `matrix`. A
// `matrix` with the same content is therefore used as the reference.

type Layout = {
  // Height of the mathfield, in px
  height: number;
  // Vertical position of each digit relative to the first character, in px
  rows: number[];
};

const ROWS = String.raw`1&2\\3&4`;
const TALL_ROWS = String.raw`1&2\\3&4\\5&6\\7&8`;

const array = (columns: string, rows = ROWS) =>
  String.raw`\begin{array}{${columns}}${rows}\end{array}`;
const matrix = (name: string, rows = ROWS) =>
  String.raw`\begin{${name}}${rows}\end{${name}}`;

test.beforeEach(async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');
  await page.waitForFunction(() => customElements.get('math-field'));
});

for (const [name, actual, reference] of [
  ['next to other content', `A=${array('cc')}`, `A=${matrix('matrix')}`],
  [
    'next to other content, with a column rule',
    `A=${array('c|c')}`,
    `A=${matrix('matrix')}`,
  ],
  // #2512
  ['on its own, with a column rule', array('l|l'), matrix('matrix')],
  // #2917, #2936
  [
    'between brackets',
    String.raw`\left[${array('cc')}\right]`,
    matrix('bmatrix'),
  ],
  [
    'between brackets, with many rows',
    String.raw`\left[${array('cc', TALL_ROWS)}\right]`,
    matrix('bmatrix', TALL_ROWS),
  ],
  [
    'between brackets, with a column rule',
    String.raw`\left[${array('c|c')}\right]`,
    matrix('bmatrix'),
  ],
  [
    'after a single brace',
    String.raw`\left\{${array('cc')}\right.`,
    matrix('bmatrix'),
  ],
  [
    'as a matrix with a column rule',
    String.raw`\begin{bmatrix*}[c|c]${ROWS}\end{bmatrix*}`,
    matrix('bmatrix'),
  ],
]) {
  test(`an array is centered on the math axis ${name}`, async ({ page }) => {
    const [actualLayout, referenceLayout]: Layout[] = await page.evaluate(
      async (formulas) => {
        const fields = formulas.map((formula) => {
          const field = document.createElement(
            'math-field'
          ) as MathfieldElement;
          field.readOnly = true;
          field.style.fontSize = '40px';
          field.value = formula;
          document.body.append(field);
          return field;
        });

        const nextFrame = () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => resolve())
          );
        await nextFrame();
        await document.fonts.ready;
        await nextFrame();

        return fields.map((field) => {
          const root = field.shadowRoot!.querySelector('.ML__latex')!;
          const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
          const range = document.createRange();
          const tops: number[] = [];
          while (walker.nextNode()) {
            if (!/^[A\d]$/.test(walker.currentNode.textContent!)) continue;
            range.selectNodeContents(walker.currentNode);
            tops.push(range.getBoundingClientRect().top);
          }
          return {
            height: field.getBoundingClientRect().height,
            rows: tops.map((top) => top - tops[0]).sort((a, b) => a - b),
          };
        });
      },
      [actual, reference]
    );

    expect(Math.abs(actualLayout.height - referenceLayout.height)).toBeLessThan(
      2
    );

    expect(actualLayout.rows.length).toBeGreaterThanOrEqual(4);
    expect(actualLayout.rows).toHaveLength(referenceLayout.rows.length);
    actualLayout.rows.forEach((top, i) =>
      expect(Math.abs(top - referenceLayout.rows[i])).toBeLessThan(1)
    );
  });
}
