import { test, expect } from '@playwright/test';
import type { MathfieldElement } from '../../src/public/mathfield-element';

test.beforeEach(async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');
  await page.waitForSelector('math-field');
});

for (const explicit of [true, false]) {
  test(`window focus restoration after ${explicit ? 'explicit' : 'native'} blur`, async ({
    page,
  }) => {
    const field = page.locator('#mf-1');
    await field.evaluate((mf) => mf.focus());
    await expect
      .poll(() => field.evaluate((mf) => !!mf.shadowRoot?.activeElement))
      .toBe(true);
    const result = await field.evaluate((mf: MathfieldElement, explicit) => {
      if (explicit) mf.blur();
      else (mf.shadowRoot?.activeElement as HTMLElement).blur();

      const blurred = document.activeElement !== mf;
      window.dispatchEvent(new Event('blur'));
      window.dispatchEvent(new Event('focus'));
      return { blurred, refocused: mf.hasFocus() };
    }, explicit);

    expect(result).toEqual({ blurred: true, refocused: !explicit });
    if (explicit) await expect(field).not.toBeFocused();
    else await expect(field).toBeFocused();
  });
}

test('an explicit blur cancels a scheduled focus', async ({ page }) => {
  const field = page.locator('#mf-1');
  const refocused = await field.evaluate(async (mf: MathfieldElement) => {
    mf.focus();
    mf.blur();
    // The keyboard sink normally receives focus after a short delay.
    await new Promise((resolve) => setTimeout(resolve, 150));
    return mf.hasFocus() || document.activeElement === mf;
  });

  expect(refocused).toBe(false);
});
