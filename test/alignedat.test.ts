import { getDefaultContext } from '../src/core/context-utils';
import {
  getMacroDefinition,
  normalizeMacroDictionary,
} from '../src/latex-commands/definitions-utils';
import { ArrayAtom } from '../src/atoms/array';
import { fromJson } from '../src/core/atom';
import { Atom } from '../src/core/atom-class';
import { parseLatex } from '../src/core/parser';
import { convertLatexToMarkup, validateLatex } from '../src/formats/conversion';

const serialize = (atoms: readonly Atom[]) =>
  Atom.serialize(atoms, { expandMacro: true });
const cells = (array: ArrayAtom) =>
  array.rows.map((row) => row.map((cell) => serialize(cell!)));

test('alignedat keeps empty cells and row separators after editing and reimport', () => {
  const source = String.raw`\begin{alignedat}{2}x&=1&&\\[2pt]&=2&z&=3\\&&&\end{alignedat}`;
  expect(validateLatex(source)).toEqual([]);
  const array = parseLatex(source)[0] as ArrayAtom;
  expect(array.environmentName).toBe('alignedat');
  expect(cells(array)).toEqual([
    ['x', '=1', '', ''],
    ['', '=2', 'z', '=3'],
    ['', '', '', ''],
  ]);
  array.setCell(0, 3, parseLatex('q'));
  const latex = serialize([array]);
  expect(latex.replace(/\s/g, '')).toBe(
    String.raw`\begin{alignedat}{2}x&=1&&q\\[2pt]&=2&z&=3\\&&&\end{alignedat}`
  );
  const fresh = parseLatex(latex)[0] as ArrayAtom;
  expect(cells(fresh)).toEqual(cells(array));
  expect(serialize([fromJson(fresh.toJson())])).toBe(latex);
  expect(convertLatexToMarkup(latex)).not.toContain('ML__error');
});

test.each([1, 2, 3, 4])('alignedat pads short rows to %i pairs', (pairs) => {
  const source = `\\begin{alignedat}{${pairs}}x&=1\\end{alignedat}`;
  const array = parseLatex(source)[0] as ArrayAtom;
  expect(array.colCount).toBe(2 * pairs);
  expect(serialize([array]).replace(/\s/g, '')).toBe(
    source.replace('=1', '=1' + '&'.repeat(2 * pairs - 2))
  );
});

test.each([
  'x&=1',
  '{0}a',
  '{5}a',
  '{99999999999}a',
  '[t]{1}a',
  '{1}a&=1&b',
  String.raw`{1}a\\[2]b`,
  String.raw`{1}a\\[2pt b`,
])('preserve rejected alignedat input %s without folding cells', (body) => {
  const source = `\\begin{alignedat}${body}\\end{alignedat}`;
  expect(validateLatex(source).length).toBeGreaterThan(0);
  const atoms = parseLatex(source);
  expect(atoms[0].type).toBe('error');
  expect(serialize(atoms)).toBe(source);
});

test('nested matrix separators belong to the matrix', () => {
  const source = String.raw`a+\begin{alignedat}{1}A&=\begin{pmatrix}1&2\\3&4\end{pmatrix}\\&=B\end{alignedat}+b`;
  expect(validateLatex(source)).toEqual([]);
  expect(serialize(parseLatex(source)).replace(/\s/g, '')).toBe(source);
});

test.each(['', String.raw`\end{alignedat`])(
  'preserve an incomplete closing tag %s',
  (end) => {
    const source = String.raw`\begin{alignedat}{1}x&=1` + end;
    expect(validateLatex(source)[0].code).toBe('unbalanced-environment');
    expect(serialize(parseLatex(source))).toBe(source);
  }
);

test('a zero gap keeps following brackets in the next cell', () => {
  const source = String.raw`\begin{alignedat}{1}a\\[0pt][2pt]&b\end{alignedat}`;
  const latex = serialize(parseLatex(source));
  const fresh = parseLatex(latex)[0] as ArrayAtom;
  expect(cells(fresh)).toEqual([
    ['a', ''],
    ['[2pt]', 'b'],
  ]);
  expect(fresh.rowGaps[0].dimension).toBe(0);
});

test('small row gaps serialize as decimal dimensions', () => {
  const source = String.raw`\begin{alignedat}{1}a\\[0.0000001pt]b\end{alignedat}`;
  const latex = serialize(parseLatex(source));
  expect(validateLatex(latex)).toEqual([]);
  expect((parseLatex(latex)[0] as ArrayAtom).rowGaps[0].dimension).toBe(1e-7);
});

test.each([
  String.raw`\begin{alignedat]junk}{1}x&=1\end{alignedat}`,
  String.raw`\begin{alignedat}{1}x&=1\end{alignedat]junk}`,
])('preserve a malformed environment tag in %s', (source) => {
  expect(validateLatex(source).length).toBeGreaterThan(0);
  expect(serialize(parseLatex(source + 'y'))).toBe(source + 'y');
});

test('a macro expanding to an interval cannot turn into a row gap', () => {
  const context = getDefaultContext();
  const macros = normalizeMacroDictionary({ interval: '[2,3]' });
  context.getMacro = (token) => getMacroDefinition(token, macros);
  const source = String.raw`\begin{alignedat}{1}a&=1\\\interval&b\end{alignedat}`;
  const latex = serialize(parseLatex(source, { context }));
  expect(validateLatex(latex)).toEqual([]);
  expect(cells(parseLatex(latex)[0] as ArrayAtom)[1]).toEqual(['[2,3]', 'b']);
});
