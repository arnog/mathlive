import '../src/core/math-environment';
import '../src/latex-commands/definitions';
import '../src/core/modes';
import { Context } from '../src/core/context';
import { getDefaultContext } from '../src/core/context-utils';
import { parseLatex } from '../src/core/parser';
import { Atom } from '../src/core/atom-class';
import { ArrayAtom } from '../src/atoms/array';
import { fixtures } from './fixtures/native-editing.json';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { randomUUID, createHash } from 'node:crypto';
const context = (seed: 'random' | number = 'random', overrideID?: string) =>
  new Context({
    from: {
      ...getDefaultContext(),
      atomIdsSettings: { seed, overrideID, groupNumbers: false },
    },
  });
beforeEach(() => {
  jest.spyOn(Date, 'now').mockReturnValue(1796910695000);
  jest.spyOn(Math, 'random').mockReturnValue(0.25);
});
afterEach(() => jest.restoreAllMocks());
test('FX04 native comment atoms must have distinct IDs with repeated clock/random samples', () => {
  const source = fixtures.find((f) => f.id === 'FX-04')!.latex;
  const root = new Atom({ type: 'root', mode: 'math' });
  root.body = parseLatex(source);
  const array = root.body!.find((a) => a.type === 'array') as ArrayAtom;
  const first = array
    .getCell(0, 5)!
    .find((a) => a.mode === 'text' && a.value === 'R')!;
  const target = array
    .getCell(2, 5)!
    .find((a) => a.mode === 'text' && a.value === 'S')!;
  expect(first).toBeDefined();
  expect(target).toBeDefined();
  const before = root.toJson(),
    ctx = context();
  const firstHTML = first.render(ctx)!.toMarkup();
  const targetHTML = target.render(ctx)!.toMarkup();
  const dir = process.env.ML_ID_DIAGNOSTIC_DIR;
  if (dir) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      dir + '/' + randomUUID() + '.json',
      JSON.stringify(
        {
          kind: 'NATIVE_CORE_RENDER_PROBE',
          browser: 'NOT_RUN',
          clock: Date.now(),
          random: Math.random(),
          productionContextSHA256: createHash('sha256')
            .update(readFileSync('src/core/context.ts'))
            .digest('hex'),
          fixture: 'FX-04',
          source,
          first: {
            id: first.id,
            value: first.value,
            branch: first.parentBranch,
            html: firstHTML,
          },
          target: {
            id: target.id,
            value: target.value,
            branch: target.parentBranch,
            html: targetHTML,
          },
          distinctIDs: first.id !== target.id,
          interpretation:
            'Allocator/Box mechanism probe; not the historical failing browser observation',
        },
        null,
        2
      )
    );
  }
  expect(root.toJson()).toEqual(before);
  expect(firstHTML).toContain(`data-atom-id="${first.id}"`);
  expect(targetHTML).toContain(`data-atom-id="${target.id}"`);
  expect(target.parentBranch).toEqual([2, 5]);
  expect(first.id).not.toBe(target.id);
});
test('unseeded allocation stays unique across native parent/child contexts and counter carries', () => {
  const parent = context(),
    child = new Context({ parent });
  const ids = Array.from({ length: 4096 }, (_, i) =>
    (i % 2 ? parent : child).makeID()
  );
  expect(new Set(ids).size).toBe(ids.length);
});
test('numeric seeded allocation and explicit overrides retain their native semantics', () => {
  const seeded = context(35);
  expect(seeded.makeID()).toBe('z');
  expect(seeded.makeID()).toBe('10');
  const override = context('random', 'forced-id');
  expect(override.makeID()).toBe('forced-id');
  expect(override.makeID()).toBe('forced-id');
  expect(new Context({ from: getDefaultContext() }).makeID()).toBeUndefined();
});
