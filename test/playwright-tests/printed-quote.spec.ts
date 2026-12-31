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

test('a printed quote toggles modes from the first keystroke', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  await page.keyboard.press('Shift+Quote');
  await expect(field).toHaveJSProperty('mode', 'text');
  await page.keyboard.type('abc');
  await page.keyboard.press('Shift+Quote');
  await expect(field).toHaveJSProperty('mode', 'math');
  await page.keyboard.press('3');
  await expect(field).toHaveJSProperty('value', '\\text{abc}3');
});

test('double quotes respect custom bindings and keep inserted text literal', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  await field.evaluate((f: MathfieldElement) => {
    f.keybindings = [{ key: 'shift+[Quote]', command: 'moveToMathfieldStart' }];
    f.value = '123';
    f.position = f.lastOffset;
  });
  await page.keyboard.press('Shift+Quote');
  expect(
    await field.evaluate((f: MathfieldElement) => [f.value, f.position, f.mode])
  ).toEqual(['123', 0, 'math']);
  await field.evaluate((f: MathfieldElement) =>
    f.executeCommand(['switchMode', 'text'])
  );
  await page.keyboard.insertText('"abc"');
  expect(await field.evaluate((f: MathfieldElement) => f.mode)).toBe('text');
  const latex = await field.evaluate((f: MathfieldElement) => f.value);
  expect(latex).toBe('\\text{\\textquotedbl abc\\textquotedbl}123');
  const imported = await page
    .locator('#mf-2')
    .evaluate((f: MathfieldElement, value) => {
      f.value = value;
      return f.value;
    }, latex);
  expect(imported).toBe(latex);
});

test('spaces following literal double quotes survive paste and reimport', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  await page.keyboard.press('Shift+Quote');
  await page.keyboard.type('a');
  const value = await field.evaluate((mf: MathfieldElement) => {
    const data = new DataTransfer();
    data.setData('text/plain', '"abc" x " foo"');
    mf.shadowRoot!.activeElement!.dispatchEvent(
      new ClipboardEvent('paste', {
        clipboardData: data,
        bubbles: true,
        composed: true,
        cancelable: true,
      })
    );
    return mf.value;
  });
  expect(value).toBe(
    '\\text{a\\textquotedbl abc\\textquotedbl\\ x \\textquotedbl\\ foo\\textquotedbl}'
  );
  const next = page.locator('#mf-2');
  await next.evaluate((mf: MathfieldElement, latex) => {
    mf.value = latex;
  }, value);
  await expect(next).toHaveJSProperty('value', value);
  await expect(next.locator('.ML__base').first()).toContainText(
    'a"abc" x " foo"'
  );
});

test('smart mode keeps a quoted single variable in text', async ({ page }) => {
  const field = page.locator('#mf-1');
  await field.evaluate((mf: MathfieldElement) => {
    mf.smartMode = true;
  });
  await page.keyboard.press('Shift+Quote');
  await page.keyboard.type('x');
  await page.keyboard.press('Shift+Quote');
  await expect(field).toHaveJSProperty('mode', 'math');
  await expect(field).toHaveJSProperty('value', '\\text{x}');
});

test('a literal quote keeps its following space across a font size change', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  await page.keyboard.press('Shift+Quote');
  await page.keyboard.type('a');
  await page.keyboard.insertText('"');
  await page.keyboard.insertText(' word');
  const latex = await field.evaluate((mf: MathfieldElement) => {
    mf.selection = { ranges: [[1, 2]] };
    mf.applyStyle({ fontSize: 8 });
    return mf.value;
  });
  const next = page.locator('#mf-2');
  await next.evaluate((mf: MathfieldElement, latex) => {
    mf.value = latex;
  }, latex);
  await expect(next.locator('.ML__base').first()).toContainText('a" word');
});
