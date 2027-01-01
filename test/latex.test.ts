import {
  convertLatexToMathMl,
  convertLatexToMarkup,
  validateLatex,
} from '../src/formats/conversion';
import { Parser, parseLatex } from '../src/core/parser';
import { Atom } from '../src/core/atom-class';

function markupAndError(formula: string): [string, string] {
  const markup = convertLatexToMarkup(formula, { defaultMode: 'math' });
  const errors = validateLatex(formula);
  if (errors.length === 0) return [markup, 'no-error'];
  return [markup, errors[0].code];
}

function error(expression: string) {
  const errors = validateLatex(expression);
  if (errors.length === 0) return 'no-error';
  return errors[0].code;
}

describe('Parser progress', () => {
  test('scanning a long literal keeps making progress', () => {
    const value = 'a'.repeat(1500);
    const parser = new Parser([...value]);
    expect(parser.scanString()).toHaveLength(value.length);
  });

  test('repeated lookahead that rewinds does not count as progress', () => {
    const parser = new Parser(['a', 'b']);
    for (let i = 0; i < 1100; i++) parser.matchKeyword('z');
    expect(parser.peek()).toBe('a');
    expect(parser.end()).toBe(true);
  });
});

describe('BASIC PARSING', () => {
  test.each([
    'x',
    ' x ', // Spaces do not matter
    '%', // '%' is start of comment
    '% comment',
    'x % comment',
    'x',
    '-12',
    '1234|/@.`abcdefgzABCDEFGZ', // Basic literals
    'a b', // Spaces are ignored
    'ab', // Same as previous
    'a~b', // ~ is space, same as previous
    'a\\space b',
    '{a}b', // Group
    '{-}', // Operator in group
    '-a', // Spacing as unary operator
    'a-', // Spacing as postfix operator
    'a-b', // Spacing as infix operator
    'a\nb',
    'a=1}',
    'a=1{', // Syntax error
    'a=1{}', // Valid
  ])('%#/ %p renders correctly', (x) => {
    expect(markupAndError(x)).toMatchSnapshot();
  });
  // expect(error('a=1}}}}{{{{')).toMatch('unbalanced-braces');
});

describe('CHARACTERS', () => {
  const ref = convertLatexToMarkup('J0');
  test.each([
    '^^4a0',
    '^^^^004a0',
    '\\char"4A 0',
    "\\char'0112 0",
    '\\char74 0',
    '\\char "004A 0',
    '\\char`J 0',
    '\\char`\\J 0',
    '\\char `\\J 0',
    '\\char   `\\J 0',
    '\\char +- +-  `\\J 0',
    '\\char +- -  `\\J 0',
    '\\char +- -- -++ `\\J 0',
    '\\unicode{"4A} 0',
    '\\unicode{"004A} 0',
    '\\unicode{x004A} 0',
  ])('%#/ %p renders as "J0"', (x) => {
    expect(convertLatexToMarkup(x)).toEqual(ref);
  });
});
describe('MATHML IDENTIFIER SCRIPTS', () => {
  test.each([
    [
      String.raw`e\pi^2\sqrt x`,
      '<mrow><mi>e</mi><mo>&#8290;</mo><msup><mi>&#x03c0;</mi><mn>2</mn></msup><msqrt><mi>x</mi></msqrt></mrow>',
    ],
    [
      String.raw`e\pi_2^3`,
      '<mrow><mi>e</mi><mo>&#8290;</mo><msubsup><mi>&#x03c0;</mi><mn>2</mn><mn>3</mn></msubsup></mrow>',
    ],
    [
      String.raw`2\alpha_1`,
      '<mrow><mn>2</mn><mo>&#8290;</mo><msub><mi>&#x03b1;</mi><mn>1</mn></msub></mrow>',
    ],
    [
      String.raw`2\pi`,
      '<mrow><mn>2</mn><mo>&#8290;</mo><mi>&#x03c0;</mi></mrow>',
    ],
    [String.raw`\pi^2`, '<msup><mi>&#x03c0;</mi><mn>2</mn></msup>'],
  ])('%p keeps multiplication outside the script node', (latex, expected) => {
    expect(convertLatexToMathMl(latex)).toBe(expected);
  });
});

describe('EXPANSION PRIMITIVES', () => {
  test.each([
    // ['\\obeyspaces =   =', '=\\space\\space\\space='],
    ['\\csname alpha\\endcsname', '\\alpha'],
    ['\\csname alph\\char"41\\endcsname', '\\alph A'],
    ['=\\sqrt\\bgroup x \\egroup=', '=\\sqrt{x}='],
    ['\\string\\alpha', '\\backslash alpha'],
    ['#?', '\\placeholder{}'],
  ])('%#/ %p matches %p', (a, b) => {
    expect(convertLatexToMarkup(a)).toMatch(convertLatexToMarkup(b));
  });
});

describe('ARGUMENTS', () => {
  test.each([
    ['a^\\frac12', 'a^{\\frac{1}{2}}'],
    ['\\sqrt3^2', '\\sqrt{3}^{2}'],
    ['\\frac12', '\\frac{1}{2}'],
    ['\\frac  1  2', '\\frac{1}{2}'],
    ['\\frac357', '\\frac{3}{5}7'],
    ['\\frac3a', '\\frac{3}{a}'],
    ['\\frac\\alpha\\beta', '\\frac{\\alpha}{\\beta}'],
    // ['\\frac{{1}}{2}', '\\frac{1}{2}'],
    ['\\frac  {  { 1  } } { 2 }', '\\frac{{1}}{2}'],
  ])('%#/ %p matches %p', (a, b) => {
    expect(convertLatexToMarkup(a)).toMatch(convertLatexToMarkup(b));
  });
  test.each(['\\frac', '\\frac{}', '\\frac{}{}'])(
    '%#/ %p renders correctly',
    (x) => {
      expect(markupAndError(x)).toMatchSnapshot();
    }
  );
});

describe('INFIX COMMANDS', () => {
  test.each([
    ['a\\over b', '\\frac{a}{b}'],
    ['a\\over b c', '\\frac{a}{bc}'],
    ['x{a+1\\over1-b}y', 'x{\\frac{a+1}{1-b}}y'],
    ['x{a+1\\over1-b\\over2}y', 'x{a+1\\over1-b2}y'],
  ])('%#/ %p matches %p', (a, b) => {
    expect(convertLatexToMarkup(a)).toMatch(convertLatexToMarkup(b));
  });

  expect(error('a\\over b \\over c')).toMatch('too-many-infix-commands');
});

describe('LONG ARROWS', () => {
  function serialize(latex: string): string {
    const atoms = parseLatex(latex, { parseMode: 'math' });
    for (const atom of atoms) atom.verbatimLatex = undefined;
    return Atom.serialize(atoms, { defaultMode: 'math' });
  }

  // In LaTeX they are symbols: what follows them is not a label
  test.each([
    ['a\\longrightarrow b', 'a\\longrightarrow b'],
    ['\\longleftarrow', '\\longleftarrow'],
    ['A\\longleftrightarrow B', 'A\\longleftrightarrow B'],
  ])('%#/ %p serializes as %p', (input, expected) => {
    expect(serialize(input)).toBe(expected);
  });

  test('a\\longrightarrow b draws the arrow, then b', () => {
    expect(convertLatexToMarkup('a\\longrightarrow b')).toContain('\u27f6');
  });

  test('mhchem still draws its arrows', () => {
    expect(error('\\ce{A -> B}')).toBe('no-error');
    expect(error('\\ce{A <=> B}')).toBe('no-error');
  });
});

describe('VARIANT SERIALIZATION (issue #2867)', () => {
  function serialize(latex: string): string {
    const atoms = parseLatex(latex, { parseMode: 'math' });
    return Atom.serialize(atoms, { defaultMode: 'math' });
  }

  test.each([
    // Single digit superscripts/subscripts don't have braces
    ['\\mathbb{R}^{0}', '\\mathbb{R}^0'],
    ['\\mathbb{R}^0', '\\mathbb{R}^0'],
    ['\\mathbb{N}_{1}', '\\mathbb{N}_1'],
    ['\\mathcal{F}^{2}', '\\mathcal{F}^2'],
    // Single letter subscripts/superscripts keep braces
    ['\\mathfrak{g}_{n}', '\\mathfrak{g}_{n}'],
    // Multi-character subscripts/superscripts should have braces
    ['\\mathbb{R}^{10}', '\\mathbb{R}^{10}'],
    ['\\mathbb{N}_{abc}', '\\mathbb{N}_{abc}'],
  ])('%#/ %p serializes as %p', (input, expected) => {
    expect(serialize(input)).toBe(expected);
  });
});

describe('BOLD ITALIC (\\bm, \\boldsymbol)', () => {
  function serialize(latex: string): string {
    const atoms = parseLatex(latex, { parseMode: 'math' });
    return Atom.serialize(atoms, { defaultMode: 'math' });
  }

  test.each([
    // `\bm` and `\boldsymbol` keep the letter's shape: italic for a Latin
    // letter, so they are not `\mathbf`, which is upright
    ['\\boldsymbol{x}', '\\bm{x}'],
    ['\\bm{x}', '\\bm{x}'],
    ['\\bm{x}^{\\top}\\mathbf{W}\\bm{x}', '\\bm{x}^{\\top}\\mathbf{W}\\bm{x}'],
    ['\\boldsymbol{\\alpha}', '\\bm{\\alpha}'],
    // Digits are upright either way
    ['\\boldsymbol{1}', '\\mathbf{1}'],
    ['\\mathbf{x}', '\\mathbf{x}'],
    ['\\mathbf{Wx}', '\\mathbf{Wx}'],
    // A bold italic variant carries its own weight
    ['\\mathbfit{x}', '\\mathbfit{x}'],
  ])('%#/ %p serializes as %p', (input, expected) => {
    expect(serialize(input)).toBe(expected);
  });

  test('\\bm{x} is drawn bold italic, \\mathbf{x} bold upright', () => {
    expect(convertLatexToMarkup('\\bm{x}')).toContain('ML__mathbfit');
    expect(convertLatexToMarkup('\\boldsymbol{x}')).toContain('ML__mathbfit');
    expect(convertLatexToMarkup('\\mathbf{x}')).not.toContain('ML__mathbfit');
    // An uppercase Greek letter is upright in TeX's letter shapes
    expect(convertLatexToMarkup('\\bm{\\Gamma}')).not.toContain('ML__mathbfit');
  });
});

describe('MATHRM SERIALIZATION (issue #2818)', () => {
  function serialize(latex: string): string {
    const atoms = parseLatex(latex, { parseMode: 'math' });
    return Atom.serialize(atoms, { defaultMode: 'math' });
  }

  test.each([
    // \mathrm should be preserved in latex-expanded format
    ['\\mathrm{d}', '\\mathrm{d}'],
    ['\\mathrm{dx}', '\\mathrm{dx}'],
    [
      '\\frac{\\mathrm{d}y}{\\mathrm{d}x}',
      '\\frac{\\mathrm{d}y}{\\mathrm{d}x}',
    ],
    ['x\\mathrm{d}x', 'x\\mathrm{d}x'],
    ['a+\\mathrm{b}+c', 'a+\\mathrm{b}+c'],
    // Other upright variants should also work
    ['\\mathsf{A}', '\\mathsf{A}'],
    ['\\mathtt{code}', '\\mathtt{code}'],
  ])('%#/ %p serializes as %p', (input, expected) => {
    expect(serialize(input)).toBe(expected);
  });
});

describe('SUBSTACK AND SUBARRAY', () => {
  // Remove the original LaTeX kept by the parser, so that the atoms are
  // serialized by their own serializers.
  function serialize(latex: string): string {
    const atoms = parseLatex(latex, { parseMode: 'math' });
    for (const atom of atoms) {
      atom.verbatimLatex = undefined;
      for (const child of atom.children) child.verbatimLatex = undefined;
    }
    return Atom.serialize(atoms, { defaultMode: 'math' });
  }

  test.each([
    ['\\sum_{\\substack{i<n\\\\j<m}}x', '\\sum_{\\substack{i<n\\\\ j<m}}x'],
    ['\\substack{a}', '\\substack{a}'],
    [
      '\\begin{subarray}{l}a\\\\b\\end{subarray}',
      '\\begin{subarray}{l}a\\\\ b\\end{subarray}',
    ],
    [
      '\\begin{subarray}{c}a\\\\b\\end{subarray}',
      '\\begin{subarray}{c}a\\\\ b\\end{subarray}',
    ],
  ])('%#/ %p serializes as %p', (input, expected) => {
    expect(serialize(input)).toBe(expected);
    expect(error(input)).toBe('no-error');
    // What it writes reads back as itself
    expect(serialize(expected)).toBe(expected);
  });

  test('\\substack is {subarray}{c}', () => {
    expect(convertLatexToMarkup('x_{\\substack{a\\\\b}}')).toBe(
      convertLatexToMarkup('x_{\\begin{subarray}{c}a\\\\b\\end{subarray}}')
    );
  });
});

describe('VALIDATE LATEX WITH MACROS', () => {
  test('custom macro is not flagged as unknown', () => {
    const errors = validateLatex('\\plimsoll', { macros: { plimsoll: '⦵' } });
    expect(errors).toHaveLength(0);
  });

  test('unknown command is still flagged without macros', () => {
    const errors = validateLatex('\\unknowncmd');
    expect(errors).toStrictEqual([
      expect.objectContaining({ code: 'unknown-command' }),
    ]);
  });

  test('unknown command is still flagged even with unrelated macros', () => {
    const errors = validateLatex('\\unknowncmd', { macros: { plimsoll: '⦵' } });
    expect(errors).toStrictEqual([
      expect.objectContaining({ code: 'unknown-command' }),
    ]);
  });
});

describe('REST* ARGUMENT COMMANDS (issue #2570)', () => {
  // Commands with {:rest*} deferred arguments should handle braced arguments
  test.each([
    '\\bf{425}',
    '\\it{text}',
    '\\bfseries{bold}',
    '\\mdseries{medium}',
    '\\upshape{upright}',
    '\\slshape{slanted}',
    '\\scshape{small caps}',
    '\\rmfamily{roman}',
    '\\sffamily{sans-serif}',
    '\\ttfamily{monospace}',
  ])('%#/ %p renders correctly', (x) => {
    expect(markupAndError(x)).toMatchSnapshot();
  });
});

describe('GENFRAC (issue #3048)', () => {
  // Remove the original LaTeX kept by the parser, so that the atoms are
  // serialized by the `\genfrac` serializer.
  function serialize(latex: string): string {
    const atoms = parseLatex(latex, { parseMode: 'math' });
    for (const atom of atoms) atom.verbatimLatex = undefined;
    return Atom.serialize(atoms, { defaultMode: 'math' });
  }

  test.each([
    ['\\genfrac{}{}{}{}{a}{b}', '\\genfrac{}{}{}{}{a}{b}'],
    ['\\genfrac(){0pt}{}{n}{k}', '\\genfrac{(}{)}{0pt}{}{n}{k}'],
    ['\\genfrac{[}{]}{1pt}{0}{a}{b}', '\\genfrac{[}{]}{1pt}{0}{a}{b}'],
    ['\\genfrac{\\lbrace}{.}{}{3}{a}{b}', '\\genfrac{\\lbrace}{}{}{3}{a}{b}'],
    ['\\genfrac{}{}{0.4pt}{2}{a+b}{c}', '\\genfrac{}{}{0.4pt}{2}{a+b}{c}'],
  ])('%#/ %p serializes as %p', (input, expected) => {
    expect(serialize(input)).toBe(expected);
    expect(error(input)).toBe('no-error');
  });

  test('\\genfrac with a zero thickness renders like \\binom', () => {
    expect(convertLatexToMarkup('\\genfrac{(}{)}{0pt}{}{n}{k}')).toBe(
      convertLatexToMarkup('\\binom{n}{k}')
    );
  });

  test('\\genfrac with default arguments renders like \\frac', () => {
    expect(convertLatexToMarkup('\\genfrac{}{}{}{}{a}{b}')).toBe(
      convertLatexToMarkup('\\frac{a}{b}')
    );
  });
});

describe('MATHML OVER/UNDER', () => {
  // `<munderover>` requires three children, `<mover>` and `<munder>` two, and
  // none of them can be bare text. See #2925
  test.each([
    ['\\xrightarrow{a}', '<mover><mo>→</mo><mi>a</mi></mover>'],
    ['\\xleftarrow{a}', '<mover><mo>←</mo><mi>a</mi></mover>'],
    ['\\xrightarrow[v]{}', '<munder><mo>→</mo><mi>v</mi></munder>'],
    [
      '\\xrightarrow[v]{av}',
      '<munderover><mo>→</mo><mi>v</mi><mrow><mi>a</mi><mo>&#8290;</mo><mi>v</mi></mrow></munderover>',
    ],
    ['\\xrightarrow{}', '<mo>→</mo>'],
    ['\\overbrace{x}', '<mover><mi>x</mi><mo>⏞</mo></mover>'],
    ['\\underbrace{x}', '<munder><mi>x</mi><mo>⏟</mo></munder>'],
    [
      '\\overrightarrow{AB}',
      '<mover><mrow><mi>A</mi><mo>&#8290;</mo><mi>B</mi></mrow><mo>→</mo></mover>',
    ],
    ['\\stackrel{a}{x}', '<mover><mi>x</mi><mi>a</mi></mover>'],
    [
      '\\stackrel{a}{\\frac{x}{y}}',
      '<mover><mfrac><mi>x</mi><mi>y</mi></mfrac><mi>a</mi></mover>',
    ],
    ['\\overset{a}{x}', '<mover><mi>x</mi><mi>a</mi></mover>'],
    ['\\underset{a}{x}', '<munder><mi>x</mi><mi>a</mi></munder>'],
    [
      '\\overset{a}{\\underset{b}{x}}',
      '<munderover><mi>x</mi><mi>b</mi><mi>a</mi></munderover>',
    ],
  ])('%#/ %p', (latex, expected) => {
    expect(convertLatexToMathMl(latex).replace(/ >/g, '>')).toBe(expected);
  });
});

describe('TILDE (issue #3150)', () => {
  const values = (latex: string, parseMode: 'math' | 'text') =>
    parseLatex(latex, { parseMode }).map((atom) => atom.value);

  test('`\\~` in math mode is a tilde, and does not swallow what follows', () => {
    expect(values('x\\~y+1', 'math')).toEqual(['x', '~', 'y', '+', '1']);
    expect(Atom.serialize(parseLatex('x\\~y+1'), {})).toBe('x\\~y+1');
  });

  test('`\\~` in text mode is the tilde accent', () => {
    expect(values('\\~n', 'text')).toEqual(['ñ']);
    expect(values('\\~{}', 'text')).toEqual(['~']);
  });
});
