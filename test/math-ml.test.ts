import { convertLatexToMathMl } from '../src/formats/conversion';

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

describe('Unicode radicals and big operators (issue #3100)', () => {
  test.each([
    ['√2', '\\sqrt2'],
    ['√{x+1}', '\\sqrt{x+1}'],
    ['√[4]{2}', '\\sqrt[4]{2}'],
    ['∛{8}', '\\sqrt[3]{8}'],
    ['\\frac{√2}{3}', '\\frac{\\sqrt2}{3}'],
    ['∑_{k=1}^{n}k', '\\sum_{k=1}^{n}k'],
    ['∏_{k=1}^{n}k', '\\prod_{k=1}^{n}k'],
    ['∫_0^1 x', '\\int_0^1 x'],
  ])('%s is the same as %s', (unicode, latex) => {
    expect(convertLatexToMathMl(unicode)).toBe(convertLatexToMathMl(latex));
  });

  test.each([
    ['√12', '\\sqrt{12}'],
    ['√1.25x', '\\sqrt{1.25}x'],
    ['∛27+1', '\\sqrt[3]{27}+1'],
    ['√(x+1)y', '\\sqrt{x+1}y'],
    ['√(1+√(x))', '\\sqrt{1+\\sqrt{x}}'],
  ])('%s has the whole number or group as its radicand', (unicode, latex) => {
    expect(convertLatexToMathMl(unicode)).toBe(convertLatexToMathMl(latex));
  });

  test('does not look for the closing parenthesis in another group', () => {
    expect(convertLatexToMathMl('\\frac{√(x}{2)}')).toBe(
      convertLatexToMathMl('\\frac{\\sqrt(x}{2)}')
    );
  });

  test('leaves text mode, \\surd and \\sqrt unchanged', () => {
    expect(convertLatexToMathMl('\\text{√2 ∑}')).toBe('<mtext >√2 ∑</mtext>');
    expect(convertLatexToMathMl('\\surd')).toBe('<mi>√</mi>');
    expect(convertLatexToMathMl('\\sqrt12')).toBe(
      '<mrow><msqrt><mn>1</mn></msqrt><mn>2</mn></mrow>'
    );
  });
});
