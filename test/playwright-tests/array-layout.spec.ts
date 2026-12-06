import { expect, test } from '@playwright/test';

import type { MathfieldElement } from '../../src/public/mathfield-element';

test('visible fences center an array while inline arrays keep their first-row baseline', async ({
  page,
}) => {
  await page.goto('/dist/playwright-test-page/');
  await page.waitForFunction(() => customElements.get('math-field'));

  const layout = await page.evaluate(async () => {
    const array = String.raw`\begin{array}{l}4\\9\\16\end{array}`;
    const expressions = [
      '4' + array,
      String.raw`\left\{${array}\right\}`,
      String.raw`\left\{${array}\right.`,
      String.raw`\left.\textstyle{${array}}\right\}`,
    ];
    const fields = expressions.map((expression) => {
      const field = document.createElement('math-field') as MathfieldElement;
      field.readOnly = true;
      field.style.fontSize = '40px';
      field.value = expression;
      document.body.append(field);
      return field;
    });
    const nextFrame = () =>
      new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    await nextFrame();
    await document.fonts.ready;
    await nextFrame();

    const content = fields[0].shadowRoot!.querySelector('.ML__content')!;
    const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    const tops: number[] = [];
    while (walker.nextNode()) {
      if (walker.currentNode.textContent !== '4') continue;
      range.selectNodeContents(walker.currentNode);
      tops.push(range.getBoundingClientRect().top);
    }
    return {
      heights: fields.map((field) => field.getBoundingClientRect().height),
      tops,
    };
  });

  expect(layout.tops).toHaveLength(2);
  expect(Math.abs(layout.tops[0] - layout.tops[1])).toBeLessThan(1);
  const [inline, ...fenced] = layout.heights;
  expect(inline).toBeGreaterThan(0);
  for (const height of fenced) expect(height).toBeLessThan(inline * 1.25);
});
