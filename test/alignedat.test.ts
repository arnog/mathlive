import { parseLatex } from '../src/core/parser';
import { fromJson } from '../src/core/atom';
import { Atom } from '../src/core/atom-class';
import { ArrayAtom } from '../src/atoms/array';
import {
  validateLatex,
  convertLatexToMarkup,
} from '../src/public/mathlive-ssr';
import { fixtures } from './fixtures/native-editing.json';

const serialize = (atoms: readonly Atom[]) =>
  Atom.serialize(atoms, { expandMacro: true });
const array = (latex: string) => parseLatex(latex)[0] as ArrayAtom;
const shape = (a: ArrayAtom) =>
  Array.from({ length: a.rowCount }, (_, r) =>
    Array.from({ length: a.colCount }, (_, c) => serialize(a.getCell(r, c)!))
  );

describe('native explicit alignedat', () => {
  test.each(['FX-02', 'FX-03', 'FX-04', 'FX-11', 'FX-14'])(
    '%s structure survives uncached serialization',
    (id) => {
      const f = fixtures.find((x) => x.id === id)!;
      const a = array(f.latex);
      expect(validateLatex(f.latex)).toEqual([]);
      expect(a.environmentName).toBe('alignedat');
      const pairs = Number(f.latex.match(/alignedat}\{(\d+)}/)![1]);
      expect(a.colCount).toBe(2 * pairs);
      expect(a.rowCount).toBe(f.expected.rows);
      const before = shape(a);
      // Independently authored empty-cell obligations from ML-REV-02.
      for (let r = 0; r < a.rowCount; r++) {
        for (let c = 2; c < 2 * pairs; c += 2) expect(before[r][c]).toBe('');
        if (r > 0) expect(before[r][0]).toBe('');
        if (
          (id === 'FX-04' && (r === 1 || r === 2)) ||
          (id !== 'FX-04' && r >= 2) ||
          (id === 'FX-11' && r === 1)
        )
          expect(before[r][1]).toBe('');
        if (id === 'FX-11') expect(before[r][5]).toBe('');
      }

      a.verbatimLatex = undefined;
      const exported = serialize([a]);
      expect(exported).toContain(`\\begin{alignedat}{${pairs}}`);
      expect(shape(array(exported))).toEqual(before);
      expect(shape(fromJson(structuredClone(a.toJson())) as ArrayAtom)).toEqual(
        before
      );
      expect(convertLatexToMarkup(exported)).not.toContain('ML__error');
    }
  );

  test.each([1, 2, 3, 4])(
    'positive count %s preserves all authored empty cells',
    (n) => {
      const a = array(
        `\\begin{alignedat}{${n}}a&=b\\\\${'&'.repeat(2 * n - 1)}\\end{alignedat}`
      );
      expect(a.colCount).toBe(2 * n);
      expect(a.rowCount).toBe(2);
      expect(shape(a)[1]).toEqual(Array(2 * n).fill(''));
    }
  );

  test.each([
    '\\begin{alignedat}{1}a&=b&c&=d\\end{alignedat}',
    '\\begin{alignedat}{0}a\\end{alignedat}',
    '\\begin{alignedat}{5}a\\end{alignedat}',
    '\\begin{alignedat}{999999999999}a\\end{alignedat}',
    '\\begin{alignedat}[t]{3}a&=b\\end{alignedat}',
  ])('rejected input is diagnosed and retained: %s', (latex) => {
    expect(validateLatex(latex).length).toBeGreaterThan(0);
    const atoms = parseLatex(latex);
    expect(atoms[0].type).toBe('error');
    expect(serialize(atoms)).toBe(latex);
  });

  test('real cell mutation invalidates cached source and retains the final pair', () => {
    const a = array(fixtures.find((f) => f.id === 'FX-11')!.latex);
    const before = shape(a);
    a.setCell(0, 5, parseLatex('q'));
    const expected = before.map((r) => [...r]);
    expected[0][5] = 'q';
    expect(shape(array(serialize([a])))).toEqual(expected);
    const fresh = array(serialize([a]));
    fresh.setCell(1, 5, parseLatex('z'));
    expected[1][5] = 'z';
    expect(shape(array(serialize([fresh])))).toEqual(expected);
    expect(shape(a)[1][5]).toBe('');
  });

  test('empty final-cell sentinel is a live native insertion boundary', () => {
    const a = array(fixtures.find((f) => f.id === 'FX-11')!.latex);
    const before = shape(a);
    const sentinel = a.getCell(0, 5)![0];
    expect(sentinel.type).toBe('first');
    expect(sentinel.parent).toBe(a);
    expect(sentinel.parentBranch).toEqual([0, 5]);
    expect(a.children.indexOf(sentinel)).toBeGreaterThanOrEqual(0);
    const q = parseLatex('q')[0];
    sentinel.parent!.addChildrenAfter([q], sentinel);
    expect(q.parentBranch).toEqual([0, 5]);
    const expected = before.map((r) => [...r]);
    expected[0][5] = 'q';
    expect(shape(a)).toEqual(expected);
    const fresh = array(serialize([a])),
      other = fresh.getCell(1, 5)![0];
    other.parent!.addChildrenAfter(parseLatex('z'), other);
    expected[1][5] = 'z';
    expect(shape(fresh)).toEqual(expected);
    expect(shape(a)[1][5]).toBe('');
  });

  test('measured finite slice: 4 pairs, 128 rows, under existing source budget', () => {
    const row = 'x&=1&&=2&&=3&&=4';
    const latex = `\\begin{alignedat}{4}${Array(128).fill(row).join('\\\\')}\\end{alignedat}`;
    expect(latex.length).toBeLessThan(200000);
    expect(array(latex).rowCount).toBe(128);
    expect(array(latex).colCount).toBe(8);
  });
});

test('explicit gaps follow alignedat boundaries through edits and fresh import', () => {
  const a = array(
    String.raw`\begin{alignedat}{1}a&=1\\[8pt]b&=2\end{alignedat}`
  );
  expect(a.rowCount).toBe(2);
  a.addRowAfter(0);
  expect(array(serialize([a])).rowGaps.map((g) => g.dimension)).toEqual([0, 8]);
  a.removeRow(1);
  expect(array(serialize([a])).rowGaps.map((g) => g.dimension)).toEqual([8]);
});
