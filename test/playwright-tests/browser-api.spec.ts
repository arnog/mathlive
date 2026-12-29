import { expect, test } from '@playwright/test';

test('the browser entry point keeps conversion helpers private', async ({
  page,
}) => {
  await page.goto('/dist/playwright-test-page/');
  const { names, options } = await page.evaluate(async () => {
    const path = '/dist/mathlive.mjs';
    const ml: typeof import('../../src/public/mathlive') = await import(path);
    const options = {};
    const element = document.createElement('div');
    element.textContent = '$$x^2$$';
    ml.renderMathInElement(element, options);
    return { names: Object.keys(ml), options: Object.keys(options) };
  });

  for (const name of [
    'convertLatexToMarkup',
    'convertLatexToMathMl',
    'convertLatexToSpeakableText',
    'convertLatexToAsciiMath',
    'convertAsciiMathToLatex',
    'validateLatex',
  ])
    expect(names).not.toContain(name);

  expect(names).toEqual(
    expect.arrayContaining([
      'MathfieldElement',
      'MathSpanElement',
      'MathDivElement',
      'LatexResourceLimitError',
    ])
  );
  expect(options).toEqual([]);
});
