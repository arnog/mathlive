import { parseLatex } from '../src/core/parser';
import { Context } from '../src/core/context';
import { getDefaultContext } from '../src/core/context-utils';
import { Atom } from '../src/core/atom-class';
import { ArrayAtom } from '../src/atoms/array';
import {
  convertLatexToMarkup,
  validateLatex,
} from '../src/public/mathlive-ssr';
import { fixtures } from './fixtures/native-editing.json';
const fixture = (id: string) => fixtures.find((x) => x.id === id)!.latex;
test.each([
  'FX-05',
  'FX-06',
  'RF-13',
  'RF-14',
  'RF-15',
  'RF-16',
  'RF-17',
  'RF-35',
])('%s renders without source/tree rewrite', (id) => {
  const source = fixture(id);
  expect(validateLatex(source)).toEqual([]);
  const root = new Atom({ type: 'root', mode: 'math' });
  root.body = parseLatex(source);
  const before = root.toJson();
  const exported = Atom.serialize(root.body!, {});
  const markup = Atom.createBox(
    new Context({ from: getDefaultContext() }),
    root.body!,
    { type: 'ignore' }
  )!.toMarkup();
  expect(root.toJson()).toEqual(before);
  expect(Atom.serialize(parseLatex(exported), {})).toBe(exported);
  if (['RF-13', 'RF-17'].includes(id))
    expect(markup).toContain('ML__system-lane');
  if (['RF-14', 'RF-15', 'RF-16', 'RF-35'].includes(id))
    expect(markup).not.toContain('ML__system-lane');
});
test('conflicting explicit lane keys conservatively retain authored order', () => {
  const source =
    '\\left\\{\\begin{array}{rrcl}x&+y&=&1\\\\y&+x&=&2\\end{array}\\right.';
  const exported = Atom.serialize(parseLatex(source), {});
  expect(convertLatexToMarkup(source)).not.toContain('ML__system-lane');
  expect(Atom.serialize(parseLatex(exported), {})).toBe(exported);
});
test('indexed explicit variables remain distinct, empty slots stay empty', () => {
  const source =
    '\\left\\{\\begin{array}{rrcl}a_1x_1&+a_2x_2&=&b\\\\123x_1&&=&c\\end{array}\\right.';
  const root = new Atom({ type: 'root', mode: 'math' });
  root.body = parseLatex(source);
  const a = root.body![1];
  const array = a.children.find((x) => x.type === 'array') as ArrayAtom;
  const json = array.toJson();
  expect(
    a.render(new Context({ from: getDefaultContext() }))!.toMarkup()
  ).toContain('ML__system-lane');
  expect(array.toJson()).toEqual(json);
  expect(array.getCell(1, 1)!.filter((a) => a.type !== 'first')).toHaveLength(
    0
  );
});

test('index identity conflicts are not merged by base glyph', () => {
  const source =
    '\\left\\{\\begin{array}{rrcl}x_1&+y&=&1\\\\x_2&+y&=&2\\end{array}\\right.';
  expect(convertLatexToMarkup(source)).not.toContain('ML__system-lane');
});

test('incompatible sibling system order falls back across scopes without merging arrays', () => {
  const system = (a: string, b: string) =>
    `\\left\\{\\begin{array}{rrcl}${a}&+${b}&=&1\\end{array}\\right.`;
  const source = `\\begin{alignedat}{1}&${system('x', 'y')}\\\\\\iff{}&${system('y', 'x')}\\end{alignedat}`;
  const root = new Atom({ type: 'root', mode: 'math' });
  root.body = parseLatex(source);
  const before = root.toJson();
  const markup = Atom.createBox(
    new Context({ from: getDefaultContext() }),
    root.body!,
    { type: 'ignore' }
  )!.toMarkup();
  expect(markup).not.toContain('ML__system-lane');
  expect(root.toJson()).toEqual(before);
  expect(
    root.children.filter(
      (a) => a.type === 'array' && (a as ArrayAtom).environmentName === 'array'
    )
  ).toHaveLength(2);
});

test('braced systems reuse the measured variable boxes of adjacent rows', () => {
  const system = String.raw`\left\{\begin{array}{rrcl}2x&+y&=&1\\x&-y&=&2\end{array}\right.`;
  const root = new Atom({ type: 'root', mode: 'math' });
  root.body = parseLatex(
    String.raw`\begin{alignedat}{1}&${system}\\&${system}\end{alignedat}`
  );
  const x = root.children.find((a) => a.value === 'x')!;
  const render = jest.spyOn(x, 'render');
  const box = Atom.createBox(
    new Context({ from: getDefaultContext() }),
    root.body!
  );
  expect(box!.toMarkup().match(/ML__system-lane/g)).toHaveLength(8);
  expect(render).toHaveBeenCalledTimes(1);
});
