import { expect, test } from '@playwright/test';
import type { MathfieldElement } from '../../src/public/mathfield-element';

test.beforeEach(async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');
  await page.waitForSelector('math-field');
});

test('split and join preserve the expression and each have one undo step', async ({
  page,
}) => {
  const result = await page
    .locator('#mf-1')
    .evaluate((mf: MathfieldElement) => {
      mf.value = 'x=1\\iff y=2';
      mf.position = 3;
      const state = () => [mf.value, mf.position];
      const commands = [
        'splitRow',
        'joinRows',
        'undo',
        'undo',
        'redo',
        'redo',
      ] as const;
      return commands.map((command) => {
        mf.executeCommand(command);
        return state();
      });
    });
  const joined = ['x=1\\iff y=2', 3];
  const split = ['\\displaylines{x=1\\\\ \\iff y=2}', 4];
  expect(result).toEqual([split, joined, split, joined, split, joined]);
});

test('join only the selected separator after import and restore its direction on undo', async ({
  page,
}) => {
  const result = await page
    .locator('#mf-1')
    .evaluate((mf: MathfieldElement) => {
      mf.value = '\\displaylines{a\\\\ x^2\\\\ =3\\\\ b}';
      mf.selection = { ranges: [[6, 7]], direction: 'backward' };
      const before = [mf.value, mf.selection];
      mf.executeCommand('joinRows');
      const joined = [mf.value, mf.position];
      mf.executeCommand('undo');
      return { before, joined, after: [mf.value, mf.selection] };
    });
  expect(result.joined).toEqual(['\\displaylines{a\\\\ x^2=3\\\\ b}', 6]);
  expect(result.after).toEqual(result.before);
});

test('split a middle row with a host binding, then undo and redo', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  const original = '\\displaylines{a\\\\ x+2\\\\ b}';
  const split = '\\displaylines{a\\\\ x\\\\ +2\\\\ b}';
  await field.evaluate((mf: MathfieldElement, original) => {
    mf.keybindings = [
      ...mf.keybindings,
      { key: 'alt+[Enter]', command: 'splitRow' },
    ];
    mf.value = original;
    mf.position = 3;
    mf.focus();
  }, original);
  await expect(field.getByRole('textbox')).toBeFocused();
  await page.keyboard.press('Alt+Enter');
  await expect(field).toHaveJSProperty('value', split);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(field).toHaveJSProperty('value', original);
  await expect(field).toHaveJSProperty('position', 3);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(field).toHaveJSProperty('value', split);
  await expect(field).toHaveJSProperty('position', 4);
});

test('reject independent equations, nested cells, content selections and read-only fields', async ({
  page,
}) => {
  await page.locator('#mf-1').evaluate((mf: MathfieldElement) => {
    function reject(
      command: 'joinRows' | 'splitRow',
      value: string,
      start: number,
      end = start
    ) {
      mf.value = value;
      mf.selection = { ranges: [[start, end]] };
      const before = JSON.stringify([mf.value, mf.selection]);
      if (
        mf.executeCommand(command) ||
        JSON.stringify([mf.value, mf.selection]) !== before
      )
        throw Error('Unexpected edit of ' + value);
    }
    reject('joinRows', '\\displaylines{x=1\\\\ y=2}', 4);
    reject('joinRows', '\\displaylines{x=1\\\\ -y=2}', 4);
    reject('joinRows', '\\displaylines{x=1\\\\ =2}', 2, 4);
    reject('joinRows', '\\displaylines{2+3\\\\ -x=1}', 4);
    reject('joinRows', '\\displaylines{x=1\\\\ \\mathbin{-}x=1}', 4);
    reject('splitRow', 'x=-y', 2);
    reject('splitRow', 'x+2=3', 1, 3);
    reject('splitRow', '\\frac{x+2}{3}', 2);
    reject('splitRow', '\\begin{pmatrix}x+2&3\\end{pmatrix}', 2);
    mf.readOnly = true;
    reject('splitRow', 'x=2', 1);
  });
});

test('a canceled split keeps redo and a synchronous host edit wins', async ({
  page,
}) => {
  const result = await page
    .locator('#mf-1')
    .evaluate((mf: MathfieldElement) => {
      mf.value = 'x=1';
      mf.position = 1;
      mf.executeCommand('splitRow');
      mf.executeCommand('undo');
      mf.addEventListener('beforeinput', (e) => e.preventDefault(), {
        once: true,
      });
      const canceled = mf.executeCommand('splitRow');
      const before = [mf.value, mf.position];
      mf.executeCommand('redo');
      const redo = mf.value;
      mf.addEventListener(
        'beforeinput',
        () => {
          mf.value = 'z=9';
        },
        { once: true }
      );
      const joined = mf.executeCommand('joinRows');
      return [canceled, before, redo, joined, mf.value];
    });
  expect(result).toEqual([
    false,
    ['x=1', 1],
    '\\displaylines{x\\\\ =1}',
    false,
    'z=9',
  ]);
});

test('the first edit after clearing history can be undone', async ({
  page,
}) => {
  const result = await page
    .locator('#mf-1')
    .evaluate((mf: MathfieldElement) => {
      mf.value = 'x=2';
      mf.position = 1;
      mf.resetUndo();
      mf.executeCommand('splitRow');
      mf.executeCommand('undo');
      const original = [mf.value, mf.position];
      mf.executeCommand('redo');
      mf.resetUndo();
      mf.executeCommand('joinRows');
      const joined = [mf.value, mf.position];
      mf.executeCommand('undo');
      return [original, joined, [mf.value, mf.position]];
    });
  expect(result).toEqual([
    ['x=2', 1],
    ['x=2', 1],
    ['\\displaylines{x\\\\ =2}', 2],
  ]);
});

test('a binary macro keeps its original spelling across a break', async ({
  page,
}) => {
  const result = await page
    .locator('#mf-1')
    .evaluate((mf: MathfieldElement) => {
      mf.value = 'x\\bmod 2';
      mf.position = 1;
      const original = mf.value;
      mf.executeCommand('splitRow');
      const split = mf.value;
      mf.executeCommand('joinRows');
      return [original, split, mf.value];
    });
  expect(result).toEqual([
    'x\\bmod2',
    '\\displaylines{x\\\\ \\bmod2}',
    'x\\bmod2',
  ]);
});
