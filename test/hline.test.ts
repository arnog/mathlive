import { ArrayAtom } from '../src/atoms/array';
import { Atom } from '../src/core/atom-class';
import { fromJson } from '../src/core/atom';
import { parseLatex } from '../src/core/parser';
import { convertLatexToMarkup, validateLatex } from '../src/formats/conversion';

function table(latex: string): ArrayAtom {
  const result = parseLatex(latex)[0];
  expect(result).toBeInstanceOf(ArrayAtom);
  return result as ArrayAtom;
}

const formulas = [
  String.raw`\begin{array}{c|rrr}1 & 2 & 3 & 4 \\ \hline & 15 & -90 & 5\end{array}`,
  String.raw`\begin{array}{c}\hline a \\ \hline b \\ \hline\hline\end{array}`,
  String.raw`\begin{matrix}\hline a \\ b \\ \hline\end{matrix}`,
  String.raw`\displaylines{\hline R=1\\ \\ \hline}`,
  String.raw`\displaylines{R=1\\ \hline}`,
  String.raw`\displaylines{a\\ \hline b\\ \hline\hline}`,
];

test.each(formulas)('renders and round trips %s', (latex) => {
  expect(validateLatex(latex)).toEqual([]);
  const array = table(latex);
  const count = (latex.match(/\\hline/g) ?? []).length;
  expect(array.hlines.reduce((a, b) => a + b, 0)).toBe(count);
  expect(convertLatexToMarkup(latex).match(/class="ML__hline"/g)).toHaveLength(
    count
  );
  const serialized = Atom.serialize([array], { expandMacro: true });
  expect(serialized.match(/\\hline/g)).toHaveLength(count);
  expect(table(serialized).hlines).toEqual(array.hlines);
  expect(table(serialized).rowCount).toBe(array.rowCount);
  const restored = fromJson(array.toJson()) as ArrayAtom;
  expect(restored.hlines).toEqual(array.hlines);
});

test('trailing rules do not add a row', () => {
  expect(
    table(String.raw`\begin{array}{c}a\\ \hline\end{array}`).rowCount
  ).toBe(1);
  expect(table(String.raw`\displaylines{a\\ \hline}`).rowCount).toBe(1);
  expect(table(String.raw`\displaylines{a\\ \\ \hline}`).rowCount).toBe(2);
});

test('row edits keep rules adjacent to their row', () => {
  const array = table(
    String.raw`\begin{array}{c}\hline a\\ \hline b\\ \hline\hline\end{array}`
  );
  expect(array.hlines).toEqual([1, 1, 2]);
  array.addRowBefore(0);
  expect(array.hlines).toEqual([0, 1, 1, 2]);
  array.addRowAfter(1);
  expect(array.hlines).toEqual([0, 1, 1, 0, 2]);
  array.removeRow(2);
  expect(array.hlines).toEqual([0, 1, 1, 2]);
  array.removeRow(2);
  expect(array.hlines).toEqual([0, 1, 2]);
});

test('nested tables keep their own rules', () => {
  const latex = String.raw`\begin{array}{c}\hline \begin{matrix}a\\ \hline b\end{matrix}\\ \hline\end{array}`;
  const array = table(latex);
  expect(array.hlines).toEqual([1, 1]);
  expect(convertLatexToMarkup(latex).match(/class="ML__hline"/g)).toHaveLength(
    3
  );
});

test('rules follow rows folded to the column limit', () => {
  const array = table(
    String.raw`\begin{array}{c}\hline a & b\\ \hline c\\ \hline\end{array}`
  );
  expect(array.rowCount).toBe(3);
  expect(array.hlines).toEqual([1, 0, 1, 1]);
  expect(table(Atom.serialize([array], { expandMacro: true })).hlines).toEqual(
    array.hlines
  );
});
