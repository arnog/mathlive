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

// The keyboard sink receives the focus after a short delay. If the button that
// was clicked loses the focus during that time because it is updated, the focus
// did not move to another element: the mathfield must still receive it.
for (const { name, update } of [
  { name: 'disabled', update: 'disable' },
  { name: 'removed', update: 'remove' },
  { name: 'replaced', update: 'replace' },
  { name: 'hidden', update: 'hide' },
  { name: 'disabled after a delay', update: 'disable-later' },
]) {
  test(`focus() from a button that is then ${name}`, async ({ page }) => {
    const field = page.locator('#mf-1');
    await field.evaluate((mf: MathfieldElement, update) => {
      const button = document.createElement('button');
      button.id = 'focus-button';
      button.textContent = 'Focus';
      button.addEventListener('click', () => {
        mf.focus();
        if (update === 'disable') button.disabled = true;
        else if (update === 'remove') button.remove();
        else if (update === 'replace')
          button.replaceWith(button.cloneNode(true));
        else if (update === 'hide') button.style.display = 'none';
        else setTimeout(() => (button.disabled = true), 20);
      });
      document.body.prepend(button);
    }, update);

    await page.locator('#focus-button').click();
    // Longer than the delay before the keyboard sink receives the focus
    await page.waitForTimeout(200);
    await page.keyboard.type('abc');

    expect(await field.evaluate((mf: MathfieldElement) => mf.value)).toBe(
      'abc'
    );
    await expect(field).toBeFocused();
  });
}

test('focus moved from an updated button to another element is kept', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  await field.evaluate((mf: MathfieldElement) => {
    const button = document.createElement('button');
    button.id = 'focus-button';
    button.textContent = 'Focus';
    button.addEventListener('click', () => {
      mf.focus();
      button.disabled = true;
      document.getElementById('ta-2')!.focus();
    });
    document.body.prepend(button);
  });

  await page.locator('#focus-button').click();
  await page.waitForTimeout(200);

  await expect(page.locator('#ta-2')).toBeFocused();
  expect(await field.evaluate((mf: MathfieldElement) => mf.hasFocus())).toBe(
    false
  );
});

test('a native blur during the focus delay is kept', async ({ page }) => {
  const field = page.locator('#mf-1');
  await field.evaluate((mf: MathfieldElement) => {
    const sink = mf.shadowRoot!.querySelector<HTMLElement>(
      '[part="keyboard-sink"]'
    )!;
    sink.focus();
    sink.blur();
  });
  await page.waitForTimeout(200);

  await expect(field).not.toBeFocused();
  expect(await field.evaluate((mf: MathfieldElement) => mf.hasFocus())).toBe(
    false
  );
});
