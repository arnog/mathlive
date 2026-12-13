import '../src/core/math-environment';
import '../src/latex-commands/definitions';
import '../src/core/modes';
import { Atom } from '../src/core/atom-class';
import { parseLatex } from '../src/core/parser';
import { PromptAtom } from '../src/atoms/prompt';

test.each([undefined, 'correct', 'incorrect'] as const)(
  'named prompt state %s retains lock and native body on fresh parse',
  (correctness) => {
    for (const locked of [false, true]) {
      const prompt = new PromptAtom(
        'p',
        correctness,
        locked,
        parseLatex('\\frac12+x')
      );
      const expected = structuredClone(prompt.toJson());
      const source = Atom.serialize([prompt], {});
      const fresh = parseLatex(source);
      expect(fresh).toHaveLength(1);
      expect(fresh[0].toJson()).toEqual(expected);
      if (locked && correctness === undefined)
        expect(source).toContain('\\placeholder[p][][locked]');
    }
  }
);
test('legacy second optional math argument is distinct from the third lock flag', () => {
  const legacy = parseLatex('\\placeholder[p][locked]{x}')[0] as PromptAtom;
  const locked = parseLatex('\\placeholder[p][][locked]{x}')[0] as PromptAtom;
  expect(legacy.locked).toBe(false);
  expect(locked.locked).toBe(true);
  expect(legacy.body?.map((a) => a.toJson())).toEqual(
    locked.body?.map((a) => a.toJson())
  );
});
