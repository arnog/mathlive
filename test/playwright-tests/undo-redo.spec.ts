import { expect, test } from '@playwright/test';
import type { MathfieldElement } from '../../src/public/mathfield-element';

test.beforeEach(async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');
  await page.waitForSelector('math-field');
});

for (const count of [1, 2]) {
  test(`redo reapplies ${count} backward deletion(s)`, async ({ page }) => {
    const result = await page
      .locator('#mf-1')
      .evaluate((mf: MathfieldElement, count) => {
        mf.value = '1+23';
        mf.position = mf.lastOffset;
        for (let i = 0; i < count; i++) mf.executeCommand('deleteBackward');
        const deleted = mf.value;
        mf.executeCommand('undo');
        const restored = mf.value;
        mf.executeCommand('redo');
        return { deleted, restored, redone: mf.value };
      }, count);

    const expected = '1+23'.slice(0, -count);
    expect(result).toEqual({
      deleted: expected,
      restored: '1+23',
      redone: expected,
    });
  });
}

test('redo reapplies a physical Backspace', async ({ page }) => {
  const field = page.locator('#mf-1');
  await field.evaluate((mf: MathfieldElement) => {
    mf.value = 'x+1';
    mf.position = mf.lastOffset;
    mf.focus();
  });
  await expect(field).toBeFocused();
  await field.press('Backspace');

  const result = await field.evaluate((mf: MathfieldElement) => {
    const deleted = mf.value;
    mf.executeCommand('undo');
    const restored = mf.value;
    mf.executeCommand('redo');
    return { deleted, restored, redone: mf.value };
  });

  expect(result).toEqual({ deleted: 'x+', restored: 'x+1', redone: 'x+' });
});

test('a cancelled deletion preserves the redo entry', async ({ page }) => {
  const result = await page
    .locator('#mf-1')
    .evaluate((mf: MathfieldElement) => {
      mf.value = 'x';
      mf.position = mf.lastOffset;
      mf.executeCommand(['insert', 'y']);
      mf.executeCommand('undo');
      const couldRedo = mf.canRedo();

      mf.addEventListener('beforeinput', (event) => event.preventDefault(), {
        once: true,
      });
      mf.executeCommand('deleteBackward');
      const rejected = mf.value;
      const canRedo = mf.canRedo();
      mf.executeCommand('redo');

      return { couldRedo, rejected, canRedo, redone: mf.value };
    });

  expect(result).toEqual({
    couldRedo: true,
    rejected: 'x',
    canRedo: true,
    redone: 'xy',
  });
});

test('redo restores a row added by a model command', async ({ page }) => {
  const result = await page
    .locator('#mf-1')
    .evaluate((mf: MathfieldElement) => {
      mf.value = 'x';
      mf.position = mf.lastOffset;
      mf.executeCommand('addRowAfter');
      const added = mf.value;
      mf.executeCommand('undo');
      const restored = mf.value;
      mf.executeCommand('redo');
      return { added, restored, redone: mf.value };
    });

  expect(result.added).not.toBe('x');
  expect(result.restored).toBe('x');
  expect(result.redone).toBe(result.added);
});
