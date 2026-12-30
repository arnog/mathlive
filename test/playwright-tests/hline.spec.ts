import { expect, test } from '@playwright/test';
import type { MathfieldElement } from '../../src/public/mathfield-element';

test.beforeEach(async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');
  await page.waitForSelector('#mf-1');
});

for (const latex of [
  String.raw`\begin{array}{c|r}\hline a & 1\\ b & 2\\ \hline\hline\end{array}`,
  String.raw`\displaylines{\hline a\\ b\\ \hline\hline}`,
]) {
  test(`draws rules at the table edges: ${latex}`, async ({ page }) => {
    const field = page.locator('#mf-1');
    await field.evaluate((mf: MathfieldElement, value) => {
      mf.value = value;
    }, latex);
    const rules = field.locator('.ML__hline');
    await expect(rules).toHaveCount(3);
    const geometry = await rules.evaluateAll((elements) =>
      elements.map((element) => {
        const line = element.getBoundingClientRect();
        const table = element.parentElement!.getBoundingClientRect();
        return {
          position: (line.top - table.top) / table.height,
          width: line.width / table.width,
        };
      })
    );
    expect(geometry[0].position).toBeCloseTo(0, 1);
    expect(geometry[1].position).toBeCloseTo(1, 1);
    expect(geometry[2].position).toBeGreaterThan(geometry[1].position);
    for (const line of geometry) expect(line.width).toBeCloseTo(1, 1);
    expect(
      await field.evaluate(
        (mf: MathfieldElement) => mf.value.match(/\\hline/g)?.length
      )
    ).toBe(3);
  });
}

for (const latex of [
  String.raw`\begin{array}{c}a\\ b\end{array}`,
  String.raw`\displaylines{a\\ b}`,
]) {
  test(`inserts and toggles with undo: ${latex}`, async ({ page }) => {
    const field = page.locator('#mf-1');
    const result = await field.evaluate((mf: MathfieldElement, value) => {
      mf.value = value;
      mf.position = mf.lastOffset - (value.startsWith('\\begin') ? 1 : 0);
      mf.executeCommand('toggleHlineBelow');
      const added = mf.value;
      mf.executeCommand('undo');
      const undone = mf.value;
      mf.executeCommand('redo');
      const redone = mf.value;
      mf.executeCommand('toggleHlineBelow');
      const removed = mf.value;
      mf.executeCommand(['insert', '\\hline']);
      return { added, undone, redone, removed, inserted: mf.value };
    }, latex);
    expect(result.added).toContain('\\hline');
    expect(result.undone).not.toContain('\\hline');
    expect(result.redone).toBe(result.added);
    expect(result.removed).not.toContain('\\hline');
    expect(result.inserted).toContain('\\hline');
    expect(result.inserted.match(/\\\\/g)).toHaveLength(1);
    await expect(field.locator('.ML__hline')).toHaveCount(1);
  });
}

test('cancelled and read-only commands preserve the value', async ({
  page,
}) => {
  const result = await page
    .locator('#mf-1')
    .evaluate((mf: MathfieldElement) => {
      mf.value = String.raw`\displaylines{a\\ b}`;
      mf.position = mf.lastOffset;
      const original = mf.value;
      mf.addEventListener('beforeinput', (event) => event.preventDefault(), {
        once: true,
      });
      mf.executeCommand('toggleHlineAbove');
      const cancelled = mf.value;
      mf.readOnly = true;
      mf.executeCommand('toggleHlineBelow');
      return { original, cancelled, readOnly: mf.value };
    });
  expect(result.cancelled).toBe(result.original);
  expect(result.readOnly).toBe(result.original);
});

test('typing hline and Enter adds a rule without a row', async ({ page }) => {
  const field = page.locator('#mf-1');
  await field.evaluate((mf: MathfieldElement) => {
    mf.value = String.raw`\displaylines{a\\ b}`;
    mf.position = mf.lastOffset;
    mf.focus();
  });
  await field.pressSequentially('\\hline');
  await field.press('Enter');
  await expect(field.locator('.ML__hline')).toHaveCount(1);
  const value = await field.evaluate((mf: MathfieldElement) => mf.value);
  expect(value).toContain('\\hline');
  expect(value.match(/\\\\/g)).toHaveLength(1);
});

test('adding a row preserves the rule below the original row', async ({
  page,
}) => {
  const field = page.locator('#mf-1');
  const result = await field.evaluate((mf: MathfieldElement) => {
    mf.value = String.raw`\displaylines{a\\ \hline b}`;
    mf.position = 1;
    mf.executeCommand('addRowAfter');
    const added = mf.value;
    mf.executeCommand('undo');
    const undone = mf.value;
    mf.executeCommand('redo');
    return { added, undone, redone: mf.value };
  });
  expect(result.added).toMatch(/a\\\\\s*\\hline/);
  expect(result.added.match(/\\\\/g)).toHaveLength(2);
  expect(result.undone.match(/\\\\/g)).toHaveLength(1);
  expect(result.redone).toBe(result.added);
});
