import type {
  MathfieldElement,
  MathSpanElement,
} from '../../src/public/mathlive';
import { expect, test } from '@playwright/test';

// Keep the timeout in the Playwright runner, outside the synchronous parser.
test('number and optional argument scans terminate and preserve following input', async ({
  page,
}) => {
  test.setTimeout(10000);
  await page.goto('/dist/playwright-test-page/');
  const result = await page.evaluate(() => {
    const field = document.querySelector<MathfieldElement>('math-field')!;
    const span = document.createElement('math-span') as MathSpanElement;
    const render = (latex: string) => {
      field.value = latex;
      field.getValue('math-ml');
      field.getValue('spoken');
      field.getValue('ascii-math');
      span.textContent = latex;
      span.render();
      return span.shadowRoot!.querySelector('[part="render"]')!;
    };

    render('\\color x1f');
    const colorErrors = field.errors;
    const hex = render('\\char x4A').textContent;
    const grouped = render('\\rule[{1em}]{1em}{2em}').innerHTML;
    const plain = render('\\rule[1em]{1em}{2em}').innerHTML;
    const recovered = render('\\rule[1em\\alpha]{1em}{2em}+z').innerHTML;
    const expected = render('\\rule{1em}{2em}+z').innerHTML;
    return { colorErrors, hex, grouped, plain, recovered, expected };
  });

  expect(result.colorErrors).toEqual([]);
  expect(result.hex).toContain('J');
  expect(result.grouped).toEqual(result.plain);
  expect(result.grouped).toContain('vertical-align:1em');
  expect(result.recovered).toContain('>z<');
  expect(result.recovered).toEqual(result.expected);
});

test('incomplete bbox styles preserve the body and following math', async ({
  page,
}) => {
  test.setTimeout(10000);
  await page.goto('/dist/playwright-test-page/');
  const result = await page.evaluate(() => {
    const field = document.querySelector<MathfieldElement>('math-field')!;
    const span = document.createElement('math-span') as MathSpanElement;
    const latex = '\\bbox[4px,rgb(1,2]{x}+z';
    field.value = latex;
    span.textContent = latex;
    span.render();
    return {
      editor: field.getValue('math-ml'),
      rendered: span.shadowRoot!.querySelector('[part="render"]')!.textContent,
    };
  });
  expect(result.editor).toMatch(/>x<.*<\/menclose>.*>z</);
  expect(result.rendered).toMatch(/x.*z/);
});
