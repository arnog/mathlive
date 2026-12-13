import { parseLatex } from '../src/core/parser';
import { Atom } from '../src/core/atom-class';
import { Context } from '../src/core/context';
import { getDefaultContext } from '../src/core/context-utils';
import { convertLatexToMarkup } from '../src/public/mathlive-ssr';

const markup = (latex: string) => convertLatexToMarkup(latex);

test.each([
  String.raw`\begin{cases}2x+3y=7\\15x-y=2\\4y=8\end{cases}`,
  String.raw`\begin{aligned}2x+3y&=7\\15x-y&=2\\4y&=8\end{aligned}`,
  String.raw`\begin{alignedat}{1}2x+3y&=7\\15x-y&=2\\4y&=8\end{alignedat}`,
  String.raw`\begin{array}{c}2x+3y=7\\15x-y=2\\4y=8\end{array}`,
])(
  'variable layout respects authored order and empty slots in %s',
  (source) => {
    const root = new Atom({ type: 'root', mode: 'math' });
    root.body = parseLatex(source);
    const before = structuredClone(root.toJson());
    const latex = Atom.serialize(root.body!, {});
    const rendered = Atom.createBox(
      new Context({ from: getDefaultContext() }),
      root.body!
    )!.toMarkup();
    expect(rendered.match(/ML__system-lane/g)).toHaveLength(6);
    expect(root.toJson()).toEqual(before);
    expect(Atom.serialize(root.body!, {})).toBe(latex);
    expect(markup(latex)).toContain('ML__system-lane');
  }
);

test.each([
  String.raw`2x+3y=7\\3y+x=8`,
  String.raw`2x+3y=7\\x+x+y=1`,
  String.raw`x^2+y=7\\x+y=1`,
  String.raw`x+y=7\\xy+y=1`,
  String.raw`x+y=7\\x=7-y\\x=1`,
  String.raw`x+y=7\\x+2y=`,
  String.raw`x+y=7\\x+2y=1=1`,
  String.raw`x+y=7&x>0\\x+2y=1&x<0`,
])('declines ambiguous or incompatible equation rows %s', (rows) => {
  expect(markup(String.raw`\begin{cases}${rows}\end{cases}`)).not.toContain(
    'ML__system-lane'
  );
});

test('decimal alignment requires a numeric right-aligned single column', () => {
  const rows = String.raw`123.4\\+2.35\\-5`;
  expect(markup(String.raw`\begin{array}{r}${rows}\end{array}`)).toContain(
    'ML__decimal'
  );
  expect(markup(String.raw`\begin{array}{c}${rows}\end{array}`)).not.toContain(
    'ML__decimal'
  );
  expect(
    markup(String.raw`\begin{array}{r}${rows}\\x.1\end{array}`)
  ).not.toContain('ML__decimal');
  expect(markup(String.raw`\begin{array}{r}1.\\2.3\end{array}`)).not.toContain(
    'ML__decimal'
  );
});

test('adjacent systems render each variable once per layout pass', () => {
  const system = String.raw`\begin{cases}2x+y=4\\x-3y=5\end{cases}`;
  const source = String.raw`\begin{gathered}${Array(8).fill(system).join('\\\\')}\end{gathered}`;
  const root = new Atom({ type: 'root', mode: 'math' });
  root.body = parseLatex(source);
  const x = root.children.find((a) => a.value === 'x')!;
  const render = jest.spyOn(x, 'render');
  const context = new Context({ from: getDefaultContext() });
  const first = Atom.createBox(context, root.body!)!.toMarkup();
  expect(first.match(/ML__system-lane/g)).toHaveLength(32);
  expect(render).toHaveBeenCalledTimes(1);
  expect(Atom.createBox(context, root.body!)!.toMarkup()).toBe(first);
  expect(render).toHaveBeenCalledTimes(2);
});

test('one full equation establishes the order for a missing term', () => {
  expect(markup(String.raw`\begin{cases}2x+y=7\\3y=6\end{cases}`)).toContain(
    'ML__system-lane'
  );
});

test('empty arrays remain renderable', () => {
  expect(() => markup(String.raw`\begin{array}{c}\end{array}`)).not.toThrow();
});
