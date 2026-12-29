import { convertLatexToMathMl } from '../src/public/mathlive-ssr';

describe('MathML function application', () => {
  const argument = '<mrow><mo>(</mo><mi>x</mi><mo>)</mo></mrow>';

  test.each([
    ["f''(x)", '<msup><mi>f</mi><mi>′′</mi></msup>'],
    ['g_1(x)', '<msub><mi>g</mi><mn>1</mn></msub>'],
    ['g_1^2(x)', '<msubsup><mi>g</mi><mn>1</mn><mn>2</mn></msubsup>'],
    ['f(x)', '<mi>f</mi>'],
  ])('%s places the function application after its base', (latex, base) => {
    expect(convertLatexToMathMl(latex)).toBe(
      `<mrow>${base}<mo>&#x2061;</mo>${argument}</mrow>`
    );
  });

  test('leaves a non-function prime unchanged', () => {
    expect(convertLatexToMathMl("y'(x)")).toBe(
      `<mrow><msup><mi>y</mi><mi>′</mi></msup>${argument}</mrow>`
    );
  });
});
