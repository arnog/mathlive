import '../src/core/math-environment';
import '../src/latex-commands/definitions';
import '../src/core/modes';
import { Atom } from '../src/core/atom-class';
import { fromJson } from '../src/core/atom';
import { PlaceholderAtom } from '../src/atoms/placeholder';
import { Context } from '../src/core/context';
import { getDefaultContext } from '../src/core/context-utils';
import { Box } from '../src/core/box';

for (const symbol of ['▢', '?', 'X']) {
  test(
    'placeholder rendering preserves actual native history data with configured glyph ' +
      symbol,
    () => {
      const root = new Atom({ type: 'root', mode: 'math' });
      const placeholder = new PlaceholderAtom({
        style: { variant: 'double-struck', color: '#f00' },
      });
      root.body = [placeholder];
      const context = new Context({
        from: { ...getDefaultContext(), placeholderSymbol: symbol },
      });
      const before = structuredClone(root.toJson()),
        revision = root.changeCounter;
      const rendered = placeholder.render(context);
      expect(rendered.value).toBe(symbol);
      expect(placeholder.value).toBeUndefined();
      expect(root.toJson()).toEqual(before);
      expect(root.changeCounter).toBe(revision);
      const restored = fromJson(before);
      const p = restored.body![1] as PlaceholderAtom;
      expect(p.render(context).value).toBe(symbol);
      expect(restored.toJson()).toEqual(before);
      expect(p.style).toMatchObject({
        variant: 'double-struck',
        color: '#f00',
      });
      const lost = fromJson({
        ...placeholder.toJson(),
        style: { variant: 'normal' },
      });
      expect(lost.toJson()).not.toEqual(placeholder.toJson());
    }
  );
}

test('custom placeholder renderer and selected caret remain render-only state', () => {
  const placeholder = new PlaceholderAtom();
  placeholder.caret = 'math';
  const before = structuredClone(placeholder.toJson());
  const context = new Context({
    from: {
      ...getDefaultContext(),
      placeholderSymbol: '?',
      renderPlaceholder: () => new Box('X', { type: 'ord' }),
    },
  });
  const rendered = placeholder.render(context);
  expect(rendered.value).toBe('X');
  expect(rendered.classes).toContain('ML__placeholder-selected');
  expect(placeholder.value).toBeUndefined();
  expect(placeholder.toJson()).toEqual(before);
});
