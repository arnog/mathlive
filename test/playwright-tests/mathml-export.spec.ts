import { test, expect } from '@playwright/test';
import type { MathfieldElement } from '../../src/public/mathfield-element';

test('a text-mode field exports text and math as MathML', async ({ page }) => {
  await page.goto('/dist/playwright-test-page/');
  await page.evaluate(() => {
    const field = document.createElement('math-field');
    field.id = 'text-field';
    field.setAttribute('default-mode', 'text');
    document.body.append(field);
  });
  const field = page.locator('#text-field');

  const fragments = await field.evaluate((mfe: MathfieldElement) => {
    return ['Words & numbers', 'Before $x^2$ after', ''].map((latex) => {
      mfe.setValue(latex, { mode: 'text' });
      return mfe.getValue('math-ml');
    });
  });

  expect(fragments[2]).toBe('');
  const parsed = await page.evaluate((sources) => {
    const parser = new DOMParser();
    return sources.slice(0, 2).map((source) => {
      const document = parser.parseFromString(
        `<math>${source}</math>`,
        'application/xml'
      );
      return {
        text: Array.from(
          document.querySelectorAll('mtext'),
          (node) => node.textContent
        ),
        scripts: Array.from(
          document.querySelectorAll('msup > *'),
          (node) => node.textContent
        ),
      };
    });
  }, fragments);

  expect(parsed).toEqual([
    { text: ['Words & numbers'], scripts: [] },
    { text: ['Before ', ' after'], scripts: ['x', '2'] },
  ]);
});
