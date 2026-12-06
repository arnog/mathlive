import { expect, test } from '@playwright/test';

import type { MathfieldElement } from '../../src/public/mathfield-element';

test.beforeEach(async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');
  await page.waitForFunction(() => customElements.get('math-field'));
  await page.evaluate(async () => {
    const field = document.createElement('math-field') as MathfieldElement;
    field.id = 'menu-test-field';
    field.setAttribute('math-virtual-keyboard-policy', 'manual');
    field.style.cssText = 'display: block; width: 260px; font-size: 31px';
    field.value = 'x^2+5';
    document.body.replaceChildren(field);

    const nextFrame = () =>
      new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    await nextFrame();
    await document.fonts.ready;
    await nextFrame();
  });
});

test.describe('touch menu', () => {
  test.use({ hasTouch: true });

  test('one tap opens the menu of an unfocused field', async ({ page }) => {
    const field = page.locator('#menu-test-field');
    const menu = field.locator('.ui-menu-container');
    const toggle = (await field.locator('[part=menu-toggle]').boundingBox())!;

    expect(
      await field.evaluate((element) => document.activeElement === element)
    ).toBe(false);
    await page.touchscreen.tap(
      toggle.x + toggle.width / 2,
      toggle.y + toggle.height / 2
    );
    await expect(menu).toBeVisible();

    const item = menu.getByRole('menuitem', { name: 'Select All' });
    await expect(item).toBeVisible();
    const itemBox = (await item.boundingBox())!;
    await page.touchscreen.tap(
      itemBox.x + itemBox.width / 2,
      itemBox.y + itemBox.height / 2
    );
    await expect(menu).toHaveCount(0);
    await expect
      .poll(() =>
        field.evaluate((element: MathfieldElement) =>
          element.getValue(element.selection, 'latex')
        )
      )
      .toBe('x^2+5');
  });
});

test('the menu still opens on mouse down', async ({ page }) => {
  const field = page.locator('#menu-test-field');
  const menu = field.locator('.ui-menu-container');
  const toggle = (await field.locator('[part=menu-toggle]').boundingBox())!;

  await page.mouse.move(
    toggle.x + toggle.width / 2,
    toggle.y + toggle.height / 2
  );
  await page.mouse.down();
  try {
    await expect(menu).toBeVisible();
  } finally {
    await page.mouse.up();
  }
});
