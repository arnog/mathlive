import '../src/core/math-environment';
import '../src/latex-commands/definitions';
import '../src/core/modes';
import { Atom } from '../src/core/atom-class';
import { parseLatex } from '../src/core/parser';
import { fromJson } from '../src/core/atom';
import { TextAtom } from '../src/atoms/text';

// A real empty text zone represents the requested comment role, not a math
// placeholder, invisible character or synthetic displayed string.
test('explicit empty native text role survives source and native JSON without adding a character', () => {
  const marker = new TextAtom('', '', {});
  expect(Atom.serialize([marker], {})).toBe('\\text{}');
  const source = '\\text{}';
  const parsed = parseLatex(source);
  expect(parsed).toHaveLength(1);
  expect(parsed[0].type).toBe('text');
  expect(parsed[0].mode).toBe('text');
  expect(parsed[0].value).toBe('');
  expect(Atom.serialize(parsed, {})).toBe(source);
  expect(fromJson(marker.toJson()).toJson()).toEqual(marker.toJson());
});

test('empty comment role remains an actual final text cell through uncached native source import', () => {
  const source = '\\begin{alignedat}{2}q&=1&&\\qquad\\text{}\\end{alignedat}';
  const parsed = parseLatex(source);
  const board: any = parsed[0];
  const cell = board.getCell(0, 3);
  expect(cell.filter((a: Atom) => a.mode === 'text')).toHaveLength(1);
  expect(cell.find((a: Atom) => a.mode === 'text').value).toBe('');
  board.verbatimLatex = undefined;
  board.isDirty = true;
  const exported = Atom.serialize(parsed, {});
  const fresh: any = parseLatex(exported)[0];
  expect(fresh.getCell(0, 3).map((a: Atom) => a.toJson())).toEqual(
    cell.map((a: Atom) => a.toJson())
  );
  expect(exported).toContain('\\text{}');
});

test.each(['\\text', '\\text{', '\\text{{}}'])(
  'partial or different text source does not acquire an explicit empty-comment marker: %s',
  (source) => {
    const parsed = parseLatex(source);
    expect(parsed.filter((a) => a.type === 'text' && a.value === '')).toEqual(
      []
    );
  }
);

test.each([
  { color: '#ff0000' },
  { fontShape: 'it' as const },
  { fontSeries: 'b' as const },
  { fontFamily: 'monospace' },
  { fontSize: 7 },
])(
  'empty text styling is retained rather than erased during fresh import: %j',
  (style) => {
    const marker = new TextAtom('', '', style),
      source = Atom.serialize([marker], {});
    const fresh = parseLatex(source);
    console.log(
      'EMPTY_TEXT_STYLE',
      JSON.stringify({ style, source, json: fresh.map((a) => a.toJson()) })
    );
    expect(fresh).toHaveLength(1);
    expect(fresh[0].mode).toBe('text');
    expect(fresh[0].value).toBe('');
    expect(fresh[0].style).toMatchObject(style);
  }
);

test('a complete no-op text scope keeps its empty role without adding a glyph', () => {
  const parsed = parseLatex('\\text{\\relax}');
  expect(
    parsed.map((a) => ({ type: a.type, mode: a.mode, value: a.value }))
  ).toEqual([{ type: 'text', mode: 'text', value: '' }]);
  expect(Atom.serialize(parsed, {})).toBe('\\text{}');
});

test('generic native math-mode text arguments retain their prior empty branch behavior', () => {
  const parsed = parseLatex('\\mbox{}');
  expect(parsed[0].body!.filter((a) => a.type !== 'first')).toEqual([]);
});

test('empty text is not an extra caret stop in ordinary mathematical inputs', () => {
  for (const source of [
    String.raw`a\text{}b`,
    String.raw`\frac{a\text{}b}{c}`,
    String.raw`\sqrt{\text{}}`,
    String.raw`\frac{a\text{\textbf{}}b}{c}`,
    String.raw`\sqrt{a\textcolor{red}{\text{}}b}`,
    String.raw`\sqrt{\textbf{}}`,
    String.raw`\begin{pmatrix}a\text{}b&2\end{pmatrix}`,
  ]) {
    const atoms = parseLatex(source).flatMap((a) => [a, ...a.children]);
    expect(atoms.some((a) => a.type === 'text' && a.value === '')).toBe(false);
  }
});
