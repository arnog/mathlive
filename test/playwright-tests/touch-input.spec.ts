import { test, expect } from '@playwright/test';
import type { MathfieldElement } from '../../src/public/mathfield-element';

test.use({ hasTouch: true });

test('triple tap selects the field after an earlier touch capture expires', async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.name));
  await page.goto('/dist/playwright-test-page/');

  const field = page.locator('#mf-1');
  const point = await field.evaluate((mfe: MathfieldElement) => {
    mfe.value = '12345';
    mfe.style.fontSize = '32px';
    mfe.mathVirtualKeyboardPolicy = 'manual';
    const bounds = mfe.getBoundingClientRect();
    return { x: bounds.left + 42, y: bounds.top + bounds.height / 2 };
  });

  await page.evaluate(() => {
    // The host handles the first two touch releases before they reach the field.
    let remaining = 2;
    document.addEventListener(
      'pointerup',
      (event) => {
        if (event.pointerType === 'touch' && remaining > 0) {
          remaining--;
          event.stopPropagation();
        }
      },
      { capture: true }
    );
  });

  for (let i = 0; i < 3; i++) await page.touchscreen.tap(point.x, point.y);

  expect(
    await field.evaluate((mfe: MathfieldElement) =>
      mfe.getValue(mfe.selection, 'latex')
    )
  ).toBe('12345');
  await field.pressSequentially('9');
  await expect(field).toHaveJSProperty('value', '9');
  expect(pageErrors).toEqual([]);
});
