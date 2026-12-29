import type { MathfieldElement } from '../../src/public/mathfield-element';
import { expect, test } from '@playwright/test';

// Keep the timeout in the Playwright runner, outside the synchronous parser.
test('number and optional argument scans terminate and preserve following input', async ({
  page,
}) => {
  test.setTimeout(10000);
  await page.goto('/dist/playwright-test-page/');
  const result = await page.evaluate(async () => {
    const path = '/dist/mathlive.mjs';
    const ml: typeof import('../../src/public/mathlive') = await import(path);
    const field = document.querySelector<MathfieldElement>('math-field')!;
    const hex = '\\char x4A';
    const grouped = '\\rule[{1em}]{1em}{2em}';
    const invalid = '\\rule[1em\\alpha]{1em}{2em}+z';

    for (const latex of ['\\color x1f', hex, grouped, invalid]) {
      field.value = latex;
      ml.convertLatexToMathMl(latex);
      ml.convertLatexToSpeakableText(latex);
      ml.convertLatexToAsciiMath(latex);
    }
    return {
      colorErrors: ml.validateLatex('\\color x1f'),
      hex: ml.convertLatexToMarkup(hex),
      grouped: ml.convertLatexToMarkup(grouped),
      plain: ml.convertLatexToMarkup('\\rule[1em]{1em}{2em}'),
      errors: ml.validateLatex(invalid).map((error) => error.code),
      recovered: ml.convertLatexToMarkup(invalid),
      expected: ml.convertLatexToMarkup('\\rule{1em}{2em}+z'),
    };
  });

  expect(result.colorErrors).toEqual([]);
  expect(result.hex).toContain('>J<');
  expect(result.grouped).toEqual(result.plain);
  expect(result.grouped).toContain('vertical-align:1em');
  expect(result.errors).toEqual(['unexpected-token']);
  expect(result.recovered).toEqual(result.expected);
});
