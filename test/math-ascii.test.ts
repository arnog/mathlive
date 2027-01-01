import {
  convertLatexToAsciiMath,
  convertAsciiMathToLatex,
} from '../src/formats/conversion';

function equalASCIIMath(latex: string, ascii: string) {
  test(latex, () => {
    expect(convertLatexToAsciiMath(latex)).toBe(ascii);
    expect(convertAsciiMathToLatex(ascii)).toBe(latex);
  });
}

describe('ASCII MATH', function () {
  equalASCIIMath('123', '123');
  equalASCIIMath('-123.456', '-123.456');
  equalASCIIMath('-123.456e9', '-123.456e9');
  equalASCIIMath('x', 'x');
  equalASCIIMath('-x', '-x');

  equalASCIIMath('npq', 'n p q');
  equalASCIIMath('2npq', '2n p q');

  expect(convertLatexToAsciiMath('(x)')).toBe('(x)');
  expect(convertAsciiMathToLatex('(x)')).toBe('\\left(x\\right)');

  expect(convertLatexToAsciiMath('(x + 1)')).toBe('(x+1)');
  expect(convertAsciiMathToLatex('(x + 1)')).toBe('\\left(x+1\\right)');

  equalASCIIMath('f\\left(x\\right)=\\sin x', 'f(x)=sin x');

  equalASCIIMath('x^{2}', 'x^2');
  equalASCIIMath('x^{234}', 'x^(234)');
  equalASCIIMath('x^{-234.56}', 'x^(-234.56)');
  equalASCIIMath('x^{-234.56}+1', 'x^(-234.56)+1');
  equalASCIIMath('x^{n}+1', 'x^n+1');
  equalASCIIMath('x^{npq}+1', 'x^(n p q)+1');
  equalASCIIMath('x^{n+2}', 'x^(n+2)');

  equalASCIIMath('x_{2}', 'x_2');
  equalASCIIMath('x_{234}', 'x_(234)');
  equalASCIIMath('x_{-234.56}', 'x_(-234.56)');
  equalASCIIMath('x_{-234.56}+1', 'x_(-234.56)+1');
  equalASCIIMath('x_{n}+1', 'x_n+1');
  equalASCIIMath('x_{npq}+1', 'x_(n p q)+1');
  equalASCIIMath('x_{n+2}', 'x_(n+2)');

  equalASCIIMath('x_{n+2}^{m+3}', 'x_(n+2)^(m+3)');

  equalASCIIMath('\\frac{1}{2}', '(1)/(2)');
  equalASCIIMath('\\frac{x+1}{x-1}', '(x+1)/(x-1)');

  equalASCIIMath('\\sqrt{2}', 'sqrt(2)');
  equalASCIIMath('\\sqrt{x+1}', 'sqrt(x+1)');

  equalASCIIMath('\\alpha +1', 'alpha+1');
  equalASCIIMath('\\Gamma +1', 'Gamma+1');
  equalASCIIMath('\\frac{\\pi }{2\\pi }', '(pi)/(2pi)');

  equalASCIIMath('x\\in \\mathbb{R} ', 'x in RR');

  // Avoid collisions with digits
  expect(convertLatexToAsciiMath('1^2 3^4')).toBe('1^2 3^4');

  equalASCIIMath('\\text{if }x>0', '"if " x>0');
  equalASCIIMath(
    '\\text{if }x>0\\text{ then }f\\left(x\\right)=x^{2}',
    '"if " x>0" then " f(x)=x^2'
  );
  // equalASCIIMath('\\begin{pmatrix}a & b & c\\end{pmatrix}', '((a),(b),(c))');

  // equalASCIIMath(
  //   '\\begin{pmatrix}a & b & c \\\\ d & e\\end{pmatrix}',
  //   '((a),(b),(c),(d),(e),())'
  // );

  // equalASCIIMath(
  //   '\\begin{bmatrix}a & b & c \\\\ d & e & f\\end{bmatrix}',
  //   '[[a],[b],[c],[d],[e],[f]]'
  // );

  equalASCIIMath('\\left\\lbrack1,1\\right\\rbrack', '[1,1]');
  equalASCIIMath('\\left\\lbrace1,1\\right\\rbrace', '{1,1}');
  equalASCIIMath('\\left(1,1\\right)', '(1,1)');

  expect(convertAsciiMathToLatex('1/2')).toBe('\\frac{1}{2}');
  expect(convertAsciiMathToLatex('(1/2)')).toBe('\\left(\\frac{1}{2}\\right)');
  expect(convertAsciiMathToLatex('1/2sin x')).toBe('\\frac{1}{2}\\sin x');
});

describe('ASCII MATH with unrecognized input', function () {
  test.each([
    ['\\', '\\'],
    ['x\\', 'x\\'],
    ['\\{x\\}', '\\{x\\}'],
    ['a \\rightarrow b', 'a\\rightarrow b'],
    ['\\left(x\\right)', '\\left(x\\right)'],
    ['say "hi', 'say"hi'],
  ])('%s', (ascii, latex) => {
    expect(convertAsciiMathToLatex(ascii)).toBe(latex);
  });

  test('escaped braces survive a round trip', () => {
    const ascii = convertLatexToAsciiMath('\\left\\{x\\right\\}');
    expect(convertAsciiMathToLatex(ascii)).toBe('\\{x\\}');
  });
});

describe('ASCII MATH arguments', () => {
  test.each([
    // A script belongs to the denominator it follows
    ['3/x^2', '\\frac{3}{x^{2}}'],
    ['1/x_1^2+1', '\\frac{1}{x_{1}^{2}}+1'],
    ['6/(x+1)^2', '\\frac{6}{\\left(x+1\\right)^{2}}'],
    ['(a)/(b)+c^2', '\\frac{a}{b}+c^{2}'],
    // Symbol names
    ['x^oo+1', 'x^{\\infty}+1'],
    ['x_alpha+1', 'x_{\\alpha}+1'],
    ['1/alpha+1', '\\frac{1}{\\alpha}+1'],
    ['2/pi r', '\\frac{2}{\\pi}r'],
    ['sqrt pi+1', '\\sqrt{\\pi}+1'],
    ['x_max+1', 'x_{\\max}+1'],
    ['int_0^pi sin x', '\\int _{0}^{\\pi}\\sin x'],
    ['x^ab', 'x^{a}b'],
    // Roots and absolute values
    ['1/sqrt(2)', '\\frac{1}{\\sqrt{2}}'],
    ['1/sqrt2+1', '\\frac{1}{\\sqrt{2}}+1'],
    ['1/\u221A2', '\\frac{1}{\\sqrt{2}}'],
    ['2^abs(x)', '2^{\\left|x\\right|}'],
    // Functions
    ['1/sin x', '\\frac{1}{\\sin x}'],
    ['1/sin(x)+1', '\\frac{1}{\\sin \\left(x\\right)}+1'],
    ['1/sin^2 x', '\\frac{1}{\\sin^{2} x}'],
    ['1/log_2 n', '\\frac{1}{\\log_{2} n}'],
    ['1/f(x)', '\\frac{1}{f\\left(x\\right)}'],
    ['v_g(t)', 'v_{g}\\left(t\\right)'],
  ])('%s', (ascii, latex) => {
    expect(convertAsciiMathToLatex(ascii)).toBe(latex);
  });
});
