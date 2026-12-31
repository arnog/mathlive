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

const augmented = String.raw`\left(\begin{array}{rr|r}1&1&5\\1&-1&1\end{array}\right)`;
async function waitForArrayRender() {
  await document.fonts.ready;
  await new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(resolve))
  );
}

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
  const item = menu.locator('li.active');
  await expect(item).toHaveText(/Add Row Before/i);
  await page.keyboard.up('Alt');
  await field.evaluate(waitForArrayRender);
  await expect(item).toBeFocused();
  await expect(item).toHaveText(/Add Row Before/i);
  await page.keyboard.press('ArrowDown');
  await expect(menu.locator('li.active')).toHaveText(/Add Row After/i, {
    timeout: 1500,
  });
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
});

test('opening a menu during initial focus keeps keyboard navigation in the menu', async ({
  page,
}) => {
  const field = page.locator('#mf-2');
  await field.evaluate((f: MathfieldElement) => {
    f.focus();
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

test('a host focus transfer during menu rebuild wins', async ({ page }) => {
  const f = page.locator('#mf-1');
  await f.locator('[part=menu-toggle]').click();
  await page.keyboard.press('ArrowDown');
  await expect(f.locator('li:focus')).toHaveCount(1);
  await f.evaluate((m: MathfieldElement) => {
    const input = document.createElement('input');
    input.id = 'host-input';
    document.body.append(input);
    m.shadowRoot!.activeElement!.addEventListener('blur', () => input.focus(), {
      once: true,
    });
  });
  await page.keyboard.press('Shift');
  await expect(page.locator('#host-input')).toBeFocused();
});
