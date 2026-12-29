import { test, expect } from '@playwright/test';

import type { MathfieldElement } from '../../src/public/mathfield-element';

test.use({ hasTouch: true });

test('a tap puts the caret at the same position as a click (#3123)', async ({
  page,
}) => {
  await page.goto('/dist/playwright-test-page/');

  const mf = page.locator('#mf-1');
  await mf.evaluate((mfe: MathfieldElement) => {
    mfe.style.fontSize = '40px';
    mfe.mathVirtualKeyboardPolicy = 'manual';
    mfe.value = String.raw`1+\frac{2}{3}+4`;
  });

  // Return the position of the caret after pressing around the right end of
  // the fraction. The points are far enough not to count as a double click.
  const positions = async (press: (x: number, y: number) => Promise<void>) => {
    const result: number[] = [];
    for (const dx of [-15, 3, -3, 12]) {
      const { x, y } = await mf.evaluate(async (mfe: MathfieldElement) => {
        mfe.position = 1;
        // Wait for the mathfield to be rendered
        await new Promise((resolve) => setTimeout(resolve, 100));
        const line = mfe
          .shadowRoot!.querySelector('.ML__frac-line')!
          .getBoundingClientRect();
        return { x: line.right, y: (line.top + line.bottom) / 2 };
      });
      await press(x + dx, y);
      result.push(await mf.evaluate((mfe: MathfieldElement) => mfe.position));
    }
    return result;
  };

  const clicks = await positions((x, y) => page.mouse.click(x, y));
  const taps = await positions((x, y) => page.touchscreen.tap(x, y));
  expect(taps).toEqual(clicks);
});
