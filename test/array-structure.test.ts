// Unit layer uses the real model/tree/history; browser UI registration is isolated.
jest.mock('../src/editor/commands', () => ({ register: jest.fn() }));
jest.mock('../src/virtual-keyboard/global', () => ({}));
jest.mock('../src/editor-mathfield/keyboard-input', () => ({}));
jest.mock('../src/editor-mathfield/render', () => ({
  requestUpdate: jest.fn(),
}));
jest.mock('../src/public/mathfield-element', () => ({
  __esModule: true,
  default: class {},
}));
import * as continuationKernel from '../src/editor-model/continuation-kernel';
import { _Mathfield } from '../src/editor-mathfield/mathfield-private';
import { MathModeEditor } from '../src/editor-mathfield/mode-editor-math';
import { parseLatex } from '../src/core/parser';
import { Atom } from '../src/core/atom-class';
import { fromJson } from '../src/core/atom';
import { ArrayAtom, isContinuationPrefixJson } from '../src/atoms/array';
import { _Model } from '../src/editor-model/model-private';
import { UndoManager } from '../src/editor/undo';
import {
  addColumnPairAfter,
  addColumnAfter,
  addColumnPairBefore,
  removeColumnPair,
  clearArrayCell,
  continueAlignedRow,
  canContinueAlignedRow,
  splitAlignedRow,
  moveAlignmentGroup,
  backspaceAlignedRow,
  replaceAlignedPrefix,
  moveAlignedContinuation,
  canMoveAlignedContinuation,
  centerAlignedContinuation,
  canCenterAlignedContinuation,
  addRowAfter,
  removeRow,
  enterRowComment,
  setRowComment,
  removeEmptyRowComment,
  preserveEmptyRootCommentContinuation,
} from '../src/editor-model/array';
import { hasNativeTabTarget } from '../src/editor-model/commands-move';
import { validateLatex } from '../src/public/mathlive-ssr';
import { fixtures } from './fixtures/native-editing.json';
const latex = (a: Atom) => Atom.serialize([a], { expandMacro: false });
function setup(
  source = '\\begin{alignedat}{2}a&=b&&c\\\\d&=e&&f\\end{alignedat}'
) {
  const root = new Atom({ type: 'root', mode: 'math' });
  root.body = parseLatex(source);
  const field: any = { dirty: true, hasEditablePrompts: false };
  const model = new _Model(field, 'math', root);
  field.model = model;
  model.contentWillChange = jest.fn(() => true);
  model.contentDidChange = jest.fn();
  model.selectionDidChange = jest.fn();
  const history = new UndoManager(model);
  history.startRecording();
  field.snapshot = () => history.snapshot();
  field.stopCoalescingUndo = () => history.stopCoalescing(model.selection);
  field.runStructuralTransaction = (edit: () => void) =>
    history.runStructuralTransaction(edit, () => field.snapshot());
  const array = () =>
    model.root.body!.find((a) => a.type === 'array') as ArrayAtom;
  const select = (r: number, c: number) => {
    model.position = model.offsetOf(array().getCell(r, c)![0]);
  };
  select(0, Math.min(1, array().colCount - 1));
  history.snapshot();
  return { model, history, array, select };
}
const rows = (a: ArrayAtom) =>
  a.rows.map((r) => r.map((c) => Atom.serialize(c!, {})));

test('pair insertion/removal retains ordered atoms, empties, JSON history and exact caret', () => {
  const { model, history, array, select } = setup();
  const initial = rows(array());
  const original = array().getCell(1, 3)![1];
  expect(addColumnPairAfter(model)).toBe(true);
  expect(rows(array())).toEqual(
    initial.map((r) => [...r.slice(0, 2), '', '', ...r.slice(2)])
  );
  expect(array().getCell(1, 5)![1]).toBe(original);
  expect(original.parentBranch).toEqual([1, 5]);
  expect(model.parentCell).toEqual([0, 2]);
  expect(latex(array())).toContain('{alignedat}{3}');
  expect(history.undo()).toBe(true);
  expect(rows(array())).toEqual(initial);
  expect(model.parentCell).toEqual([0, 1]);
  expect(history.redo()).toBe(true);
  expect(model.parentCell).toEqual([0, 2]);
  expect(removeColumnPair(model)).toBe(true);
  expect(rows(array())).toEqual(initial);
  select(1, 0);
  expect(addColumnPairBefore(model)).toBe(true);
  expect(model.parentCell).toEqual([1, 0]);
  expect(array().colCount).toBe(6);
});
test('row and clear operations preserve authored empty slots and adjacent content', () => {
  const { model, history, array } = setup();
  const initial = rows(array());
  expect(addRowAfter(model)).toBe(true);
  expect(rows(array())).toEqual([initial[0], ['', '', '', ''], initial[1]]);
  expect(model.parentCell).toEqual([1, 1]);
  expect(removeRow(model)).toBe(true);
  expect(rows(array())).toEqual(initial);
  expect(clearArrayCell(model)).toBe(true);
  expect(rows(array())[1][1]).toBe('');
  expect(history.undo()).toBe(true);
  expect(rows(array())).toEqual(initial);
});
test('capacity, minimum, noncollapsed selection and veto reject without mutation', () => {
  const { model, array } = setup(
    '\\begin{alignedat}{4}a&=b&&c&&d&&e\\end{alignedat}'
  );
  const before = latex(array());
  expect(addColumnPairAfter(model)).toBe(false);
  expect(latex(array())).toBe(before);
  const single = setup('\\begin{alignedat}{1}a&=b\\end{alignedat}');
  expect(removeColumnPair(single.model)).toBe(false);
  expect(removeRow(single.model)).toBe(false);
  single.model.contentWillChange = jest.fn(() => false);
  expect(clearArrayCell(single.model)).toBe(false);
  expect(rows(single.array())[0][1]).toBe('=b');
  model.selection = { ranges: [[1, 2]] };
  expect(clearArrayCell(model)).toBe(false);
});
test.each(['FX-05', 'FX-07', 'FX-10', 'FX-21'])(
  '%s keeps native nested separators and text ampersands',
  (id) => {
    const f = fixtures.find((f) => f.id === id)!;
    expect(validateLatex(f.latex)).toEqual([]);
    const a = parseLatex(f.latex)[0] as ArrayAtom;
    expect(a.rowCount).toBe(2);
    expect(a.colCount).toBe(id === 'FX-10' ? 2 : 4);
    if (id === 'FX-05') {
      const cases = a.children.filter((a) => a.type === 'array') as ArrayAtom[];
      expect(cases).toHaveLength(3);
      for (const inner of cases) {
        expect(inner.rowCount).toBe(2);
        expect(inner.colCount).toBe(1);
      }
    }
    if (id === 'FX-07') {
      const inner = a.children.filter((a) => a.type === 'array') as ArrayAtom[];
      expect(inner).toHaveLength(3);
      for (const m of inner) {
        expect(m.rowCount).toBe(2);
        expect(m.colCount).toBe(2);
      }
    }
    const re = parseLatex(latex(a))[0] as ArrayAtom;
    expect(rows(re)).toEqual(rows(a));
    if (id === 'FX-21') expect(latex(re)).toContain('\\&');
    if (id === 'FX-10') expect(latex(re)).toContain('\\neg');
  }
);
test.each([
  '\\begin{alignedat}{2}a&=',
  '\\begin{alignedat}{2}a&=b\\end{matrix}',
  '\\begin{alignedat}a&=b\\end{alignedat}',
  '\\begin{alignedat}{2}a&=b\\\\[2pt c&=d\\end{alignedat}',
  '\\begin{alignedat}{2}a&=b\\\\[2]c&=d\\end{alignedat}',
  '\\begin{alignedat}{1.5}a&=b\\end{alignedat}',
  '\\begin{alignedat}{99999}a&=b\\end{alignedat}',
])('malformed input retains diagnosed recoverable source: %s', (source) => {
  expect(validateLatex(source).length).toBeGreaterThan(0);
  const a = parseLatex(source);
  expect(a[0].type).toBe('error');
  expect(Atom.serialize(a, {}).replace(/\s/g, '')).toBe(
    source.replace(/\s/g, '')
  );
});
test('unknown command remains after an unaffected native cell edit', () => {
  const f = fixtures.find((f) => f.id === 'FX-20')!;
  const a = parseLatex(f.latex)[0] as ArrayAtom;
  expect(validateLatex(f.latex).some((e) => e.code === 'unknown-command')).toBe(
    true
  );
  a.setCell(0, 0, parseLatex('z'));
  const exported = latex(a);
  expect(exported).toContain('\\notDefinedForThisFixture');
  expect(exported).toContain('x');
  expect(
    validateLatex(exported).some((e) => e.code === 'unknown-command')
  ).toBe(true);
});

test('stale beforeinput selection cannot redirect an explicit mutation', () => {
  const { model, array } = setup();
  const before = rows(array());
  model.contentWillChange = jest.fn(() => {
    model.position = model.offsetOf(array().getCell(1, 0)![0]);
    return true;
  });
  expect(addColumnPairAfter(model)).toBe(false);
  expect(rows(array())).toEqual(before);
});
test('pair removal explicitly deletes only that pair and detaches its atoms', () => {
  const { model, array } = setup();
  const before = rows(array()),
    deleted = array().getCell(0, 0)![1];
  expect(removeColumnPair(model)).toBe(true);
  expect(rows(array())).toEqual(before.map((r) => r.slice(2)));
  expect(deleted.parent).toBeUndefined();
  expect(deleted.parentBranch).toBeUndefined();
  expect(array().colCount).toBe(2);
  expect(latex(array())).toContain('{alignedat}{1}');
});
test('matrix explicit row history remains inside the nested matrix', () => {
  const { model, array, history } = setup(
    fixtures.find((f) => f.id === 'FX-07')!.latex
  );
  const inner = array().children.find((a) => a.type === 'array') as ArrayAtom;
  model.position = model.offsetOf(inner.getCell(0, 1)![0]);
  const before = latex(array());
  expect(addColumnPairAfter(model)).toBe(false);
  expect(clearArrayCell(model)).toBe(false);
  expect(addRowAfter(model)).toBe(true);
  expect(inner.rowCount).toBe(3);
  expect(array().rowCount).toBe(2);
  expect(history.undo()).toBe(true);
  expect(latex(array())).toBe(before);
  expect(model.parentEnvironment?.environmentName).toBe('pmatrix');
});

test('nested alignedat pair mutation belongs only to the innermost environment', () => {
  const { model, array } = setup(
    '\\begin{alignedat}{2}a&=\\begin{alignedat}{1}b&=c\\end{alignedat}&&d\\end{alignedat}'
  );
  const outer = array(),
    inner = outer.children.find((a) => a.type === 'array') as ArrayAtom;
  const outerFirst = outer.getCell(0, 0)![1],
    outerLast = outer.getCell(0, 3)![1];
  model.position = model.offsetOf(inner.getCell(0, 1)![0]);
  expect(addColumnPairBefore(model)).toBe(true);
  expect(outer.colCount).toBe(4);
  expect(inner.colCount).toBe(4);
  expect(outer.getCell(0, 0)![1]).toBe(outerFirst);
  expect(outer.getCell(0, 3)![1]).toBe(outerLast);
  expect(rows(inner)).toEqual([['', '', 'b', '=c']]);
  const fresh = parseLatex(latex(outer))[0] as ArrayAtom;
  expect(fresh.colCount).toBe(4);
  expect(
    (fresh.children.find((a) => a.type === 'array') as ArrayAtom).colCount
  ).toBe(4);
});

test('new terminal pair and entirely blank rows survive uncached export', () => {
  const { model, array } = setup(fixtures.find((f) => f.id === 'FX-11')!.latex);
  model.position = model.offsetOf(array().getCell(0, 5)![0]);
  expect(addColumnPairAfter(model)).toBe(true);
  expect(array().colCount).toBe(8);
  expect(addRowAfter(model)).toBe(true);
  const fresh = parseLatex(latex(array()))[0] as ArrayAtom;
  expect(fresh.colCount).toBe(8);
  expect(fresh.rowCount).toBe(3);
  expect(rows(fresh)[1]).toEqual(Array(8).fill(''));
  for (const row of rows(fresh)) {
    expect(row[6]).toBe('');
    expect(row[7]).toBe('');
  }
});

test('matrix placeholder selection remains eligible and new placeholder stays selected', () => {
  const { model, array, history } = setup(
    '\\begin{pmatrix}\\placeholder{}&\\placeholder{}\\\\\\placeholder{}&\\placeholder{}\\end{pmatrix}'
  );
  const first = array().getCell(0, 0)![1];
  model.setSelection(model.offsetOf(first) - 1, model.offsetOf(first));
  expect(model.selectionIsPlaceholder).toBe(true);
  const before = rows(array()),
    beforeRange = structuredClone(model.selection.ranges);
  expect(addRowAfter(model)).toBe(true);
  expect(array().rowCount).toBe(3);
  const placeholder = array().getCell(1, 0)![1],
    offset = model.offsetOf(placeholder);
  expect(model.selection.ranges).toEqual([[offset - 1, offset]]);
  expect(model.selection.ranges).toEqual([[5, 6]]);
  expect(model.selectionIsPlaceholder).toBe(true);
  expect(history.undo()).toBe(true);
  expect(rows(array())).toEqual(before);
  expect(model.selection.ranges).toEqual(beforeRange);
  expect(model.selectionIsPlaceholder).toBe(true);
  expect(history.redo()).toBe(true);
  expect(model.selectionIsPlaceholder).toBe(true);
});

test('actual insert separator owns exactly one committed native history state', () => {
  const { model, array, history } = setup(
    '\\begin{alignedat}{1}a&=b\\end{alignedat}'
  );
  const field = model.mathfield as any;
  field.flushInlineShortcutBuffer = jest.fn();
  const before = rows(array()),
    beforeSelection = structuredClone(model.selection);
  expect(_Mathfield.prototype.insert.call(field, '\\\\')).toBe(true);
  expect(array().rowCount).toBe(2);
  const after = rows(array());
  expect(history.undo()).toBe(true);
  expect(array().rowCount).toBe(1);
  expect(rows(array())).toEqual(before);
  expect(model.selection.ranges).toEqual(beforeSelection.ranges);
  expect(history.canUndo()).toBe(false);
  expect(history.redo()).toBe(true);
  expect(rows(array())).toEqual(after);
});

test('actual rejected ampersand insert preserves source, selection and undo/redo availability', () => {
  const { model, array, history } = setup();
  const field = model.mathfield as any;
  field.flushInlineShortcutBuffer = jest.fn();
  const before = latex(array()),
    selection = structuredClone(model.selection);
  expect(history.canUndo()).toBe(false);
  expect(history.canRedo()).toBe(false);
  const rejected = _Mathfield.prototype.insert.call(field, '&');
  expect(rejected).toBe(false);
  expect(latex(array())).toBe(before);
  expect(model.selection).toEqual(selection);
  expect(history.canUndo()).toBe(false);
  expect(history.canRedo()).toBe(false);
  // Rejection must retain existing Undo, then existing Redo after undoing it.
  expect(addColumnPairAfter(model)).toBe(true);
  const pairSource = latex(array()),
    pairSelection = structuredClone(model.selection);
  expect(_Mathfield.prototype.insert.call(field, '&')).toBe(false);
  expect(latex(array())).toBe(pairSource);
  expect(model.selection).toEqual(pairSelection);
  expect(history.canUndo()).toBe(true);
  expect(history.canRedo()).toBe(false);
  expect(history.undo()).toBe(true);
  const undoneSelection = structuredClone(model.selection);
  expect(history.canRedo()).toBe(true);
  expect(_Mathfield.prototype.insert.call(field, '&')).toBe(false);
  expect(latex(array())).toBe(before);
  expect(model.selection).toEqual(undoneSelection);
  expect(history.canUndo()).toBe(false);
  expect(history.canRedo()).toBe(true);
  expect(history.redo()).toBe(true);
  expect(array().colCount).toBe(6);
});

test('row-end relation continuation inserts locally with one native undo and logical selection', () => {
  const { model, history, array } = setup();
  const cell = array().getCell(0, 1)!;
  model.position = model.offsetOf(cell[cell.length - 1]);
  history.reset();
  history.snapshot();
  const before = rows(array()),
    selection = structuredClone(model.selection);
  expect(continueAlignedRow(model)).toBe(true);
  expect(rows(array())).toEqual([before[0], ['', '=', '', ''], before[1]]);
  expect(model.parentCell).toEqual([1, 1]);
  expect(model.at(model.position).value).toBe('=');
  const after = latex(array()),
    afterSelection = structuredClone(model.selection);
  expect(history.undo()).toBe(true);
  expect(rows(array())).toEqual(before);
  expect(model.selection.ranges).toEqual(selection.ranges);
  expect(history.canUndo()).toBe(false);
  expect(history.redo()).toBe(true);
  expect(latex(array())).toBe(after);
  expect(model.selection.ranges).toEqual(afterSelection.ranges);
});

test('continuation rejects midcell, veto and stale callback without history', () => {
  const { model, history, array, select } = setup();
  const before = latex(array());
  select(0, 1);
  expect(continueAlignedRow(model)).toBe(false);
  model.position = model.offsetOf(array().getCell(0, 1)!.at(-1)!);
  model.contentWillChange = jest.fn(() => false);
  expect(continueAlignedRow(model)).toBe(false);
  expect(latex(array())).toBe(before);
  expect(history.canUndo()).toBe(false);
  model.contentWillChange = jest.fn(() => {
    select(1, 1);
    return true;
  });
  expect(continueAlignedRow(model)).toBe(false);
  expect(latex(array())).toBe(before);
  expect(history.canUndo()).toBe(false);
});

test('generated prefix and empty-row deletion restore native provenance through undo/redo', () => {
  const { model, history, array } = setup();
  model.position = model.offsetOf(array().getCell(0, 1)!.at(-1)!);
  history.reset();
  history.snapshot();
  const source = latex(array()),
    originalSelection = structuredClone(model.selection);
  expect(continueAlignedRow(model)).toBe(true);
  expect(array().generatedContinuation?.phase).toBe('prefix');
  expect(backspaceAlignedRow(model)).toBe(true);
  expect(array().rowCount).toBe(3);
  expect(array().generatedContinuation?.phase).toBe('empty');
  expect(model.parentCell).toEqual([1, 1]);
  expect(history.undo()).toBe(true);
  expect(array().generatedContinuation?.phase).toBe('prefix');
  expect(history.redo()).toBe(true);
  expect(array().generatedContinuation?.phase).toBe('empty');
  expect(backspaceAlignedRow(model)).toBe(true);
  expect(latex(array())).toBe(source);
  expect(model.selection.ranges).toEqual(originalSelection.ranges);
  expect(array().generatedContinuation).toBeUndefined();
  expect(history.undo()).toBe(true);
  expect(array().generatedContinuation?.phase).toBe('empty');
  expect(history.redo()).toBe(true);
  expect(latex(array())).toBe(source);
});

test('imported identical row is authored; edits permanently end transient provenance until native undo', () => {
  const { model, history, array } = setup();
  model.position = model.offsetOf(array().getCell(0, 1)!.at(-1)!);
  expect(continueAlignedRow(model)).toBe(true);
  const exported = latex(array());
  const imported = setup(exported);
  imported.model.position = imported.model.offsetOf(
    imported.array().getCell(1, 1)!.at(-1)!
  );
  expect(backspaceAlignedRow(imported.model)).toBe(false);
  const prefix = array().getCell(1, 1)![1];
  prefix.value = '<';
  prefix.command = '<';
  prefix.isDirty = true;
  history.snapshot();
  expect(array().generatedContinuation).toBeUndefined();
  prefix.value = '=';
  prefix.command = '=';
  prefix.isDirty = true;
  expect(backspaceAlignedRow(model)).toBe(false);
  expect(history.undo()).toBe(true);
  expect(array().generatedContinuation?.phase).toBe('prefix');
  expect(backspaceAlignedRow(model)).toBe(true);
});

test('compatible generated-prefix replacement retains lane/provenance and native history', () => {
  const { model, history, array } = setup();
  model.position = model.offsetOf(array().getCell(0, 1)!.at(-1)!);
  expect(continueAlignedRow(model)).toBe(true);
  expect(backspaceAlignedRow(model)).toBe(true);
  const before = rows(array());
  expect(replaceAlignedPrefix(model, '<')).toBe(true);
  expect(rows(array())[1]).toEqual(['', '<', '', '']);
  expect(array().generatedContinuation?.col).toBe(1);
  expect(array().generatedContinuation?.phase).toBe('prefix');
  expect(history.undo()).toBe(true);
  expect(rows(array())).toEqual(before);
  expect(array().generatedContinuation?.phase).toBe('empty');
  expect(history.redo()).toBe(true);
  expect(rows(array())[1][1]).toBe('<');
  expect(replaceAlignedPrefix(model, '\\iff')).toBe(false);
  expect(replaceAlignedPrefix(model, '\\unknown')).toBe(false);
  expect(replaceAlignedPrefix(model, '<')).toBe(false);
  expect(backspaceAlignedRow(model)).toBe(true);
  expect(backspaceAlignedRow(model)).toBe(true);
});

test('scripted array keeps continuation provenance through native undo', () => {
  const { model, history, array } = setup(
    '\\begin{alignedat}{1}x&=b\\end{alignedat}^{2}'
  );
  model.position = model.offsetOf(array().getCell(0, 1)!.at(-1)!);
  expect(continueAlignedRow(model)).toBe(true);
  expect(backspaceAlignedRow(model)).toBe(true);
  expect(history.undo()).toBe(true);
  expect(array().generatedContinuation?.phase).toBe('prefix');
  expect(backspaceAlignedRow(model)).toBe(true);
});

test('generated lane movement preserves operator memory, original return cell and native undo', () => {
  const { model, history, array } = setup(
    '\\begin{alignedat}{2}a&\\iff b&c&=d\\\\e&\\iff f&g&=h\\end{alignedat}'
  );
  model.position = model.offsetOf(array().getCell(0, 3)!.at(-1)!);
  const original = structuredClone(model.selection);
  expect(continueAlignedRow(model)).toBe(true);
  expect(replaceAlignedPrefix(model, '<')).toBe(true);
  expect(moveAlignedContinuation(model, 'parent')).toBe(true);
  expect(rows(array())[1]).toEqual(['', '\\iff', '', '']);
  expect(moveAlignedContinuation(model, 'deeper')).toBe(true);
  expect(rows(array())[1]).toEqual(['', '', '', '<']);
  expect(history.undo()).toBe(true);
  expect(model.parentCell).toEqual([1, 1]);
  expect(history.redo()).toBe(true);
  expect(model.parentCell).toEqual([1, 3]);
  expect(moveAlignedContinuation(model, 'parent')).toBe(true);
  expect(backspaceAlignedRow(model)).toBe(true);
  expect(backspaceAlignedRow(model)).toBe(true);
  expect(model.selection.ranges).toEqual(original.ranges);
});

test('logical prefix recognition preserves complete macro and rejects changed or partial body', () => {
  const { model, array } = setup(
    '\\begin{alignedat}{1}a&\\iff b\\end{alignedat}'
  );
  model.position = model.offsetOf(array().getCell(0, 1)!.at(-1)!);
  const macro = array().getCell(0, 1)![1];
  const json = macro.toJson();
  expect(isContinuationPrefixJson(json)).toBe(true);
  expect(
    isContinuationPrefixJson({
      type: 'macro',
      command: '\\iff',
      body: 'partial',
    })
  ).toBe(false);
  const altered = structuredClone(json);
  altered.body.find((a: any) => a.type === 'mrel').value = 'x';
  expect(isContinuationPrefixJson(altered)).toBe(false);
  expect(continueAlignedRow(model)).toBe(true);
  expect(array().getCell(1, 1)![1].toJson()).toEqual(json);
});

test('generated root position is a native empty first cell with recoverable lane memory', () => {
  const { model, history, array } = setup(
    '\\begin{alignedat}{2}123456a&\\iff b&c&=d\\end{alignedat}'
  );
  model.position = model.offsetOf(array().getCell(0, 3)!.at(-1)!);
  expect(continueAlignedRow(model)).toBe(true);
  expect(moveAlignedContinuation(model, 'parent')).toBe(true);
  expect(moveAlignedContinuation(model, 'parent')).toBe(true);
  expect(array().generatedContinuation?.root).toBe(true);
  expect(model.parentCell).toEqual([1, 0]);
  expect(array().rows[1].every((c) => c!.length === 1)).toBe(true);
  expect(moveAlignedContinuation(model, 'parent')).toBe(false);
  expect(history.undo()).toBe(true);
  expect(array().generatedContinuation?.root).not.toBe(true);
  expect(history.redo()).toBe(true);
  expect(array().generatedContinuation?.root).toBe(true);
  expect(moveAlignedContinuation(model, 'deeper')).toBe(true);
  expect(model.parentCell).toEqual([1, 1]);
});

test.each(['+', '\\sqrt{}', '\\frac{a}{}'])(
  'incomplete operand %s is preserved without automatic continuation',
  (operand) => {
    const { model, history, array } = setup(
      `\\begin{alignedat}{1}x&=${operand}\\end{alignedat}`
    );
    model.position = model.offsetOf(array().getCell(0, 1)!.at(-1)!);
    const before = latex(array());
    expect(continueAlignedRow(model)).toBe(false);
    expect(latex(array())).toBe(before);
    expect(history.canUndo()).toBe(false);
  }
);

test('native continuation consults the one canonical rule table and refuses a blocked decision', () => {
  const { model, history, array } = setup();
  model.position = model.offsetOf(array().getCell(0, 1)!.at(-1)!);
  const realDecide = continuationKernel.decide;
  const spy = jest.spyOn(continuationKernel, 'decide');
  try {
    expect(continueAlignedRow(model)).toBe(true);
    expect(spy.mock.results.at(-1)!.value.chosen).toBe('continue');
    expect(backspaceAlignedRow(model)).toBe(true);
    expect(spy.mock.results.at(-1)!.value.chosen).toBe(
      'delete-generated-prefix'
    );
    const source = latex(array()),
      selection = structuredClone(model.selection),
      canUndo = history.canUndo();
    spy.mockImplementationOnce((state, event) => ({
      ...realDecide(state, event),
      disposition: 'blocked',
      chosen: null,
      after: structuredClone(state),
    }));
    expect(replaceAlignedPrefix(model, '<')).toBe(false);
    expect(latex(array())).toBe(source);
    expect(model.selection).toEqual(selection);
    expect(history.canUndo()).toBe(canUndo);
    expect(spy.mock.results.at(-1)!.value.disposition).toBe('blocked');
  } finally {
    spy.mockRestore();
  }
});

test.each(['\\sqrt{16}', '\\frac{a}{b}', 'x^2', '\\left|x\\right|'])(
  'complete native composite %s remains eligible',
  (operand) => {
    const { model, array } = setup(
      `\\begin{alignedat}{1}x&=${operand}\\end{alignedat}`
    );
    model.position = model.offsetOf(array().getCell(0, 1)!.at(-1)!);
    expect(continueAlignedRow(model)).toBe(true);
  }
);

test('manual cross-family change in an existing lane abstains instead of reusing its axis', () => {
  const { model, history, array } = setup(
    '\\begin{alignedat}{1}x&=b\\\\&\\iff c\\end{alignedat}'
  );
  model.position = model.offsetOf(array().getCell(1, 1)!.at(-1)!);
  const before = latex(array());
  expect(continueAlignedRow(model)).toBe(false);
  expect(latex(array())).toBe(before);
  expect(history.canUndo()).toBe(false);
});

test('an existing generated row cannot be orphaned by a second continuation elsewhere', () => {
  const { model, history, array } = setup();
  model.position = model.offsetOf(array().getCell(0, 1)!.at(-1)!);
  expect(continueAlignedRow(model)).toBe(true);
  model.position = model.offsetOf(array().getCell(2, 1)!.at(-1)!);
  const before = latex(array()),
    pending = structuredClone(array().generatedContinuation);
  expect(continueAlignedRow(model)).toBe(false);
  expect(latex(array())).toBe(before);
  expect(array().generatedContinuation).toEqual(pending);
  expect(history.undo()).toBe(true);
  expect(array().rowCount).toBe(2);
});

test('read-only state observation during selection cannot drop generated provenance from undo', () => {
  const { model, history, array } = setup();
  model.position = model.offsetOf(array().getCell(0, 1)!.at(-1)!);
  model.selectionDidChange = jest.fn(() => {
    model.getState();
  });
  expect(continueAlignedRow(model)).toBe(true);
  expect(array().generatedContinuation?.phase).toBe('prefix');
  expect(backspaceAlignedRow(model)).toBe(true);
  expect(history.undo()).toBe(true);
  expect(array().generatedContinuation?.phase).toBe('prefix');
});

test.each(['cell', 'snapshot'])(
  'failed continuation %s restores native content, selection and redo branch',
  (fault) => {
    const { model, history, array } = setup();
    const cell = array().getCell(0, 1)!;
    model.position = model.offsetOf(cell[cell.length - 1]);
    expect(continueAlignedRow(model)).toBe(true);
    expect(history.undo()).toBe(true);
    const before = structuredClone(model.getState());
    expect(history.canRedo()).toBe(true);
    if (fault === 'cell') {
      jest.spyOn(array(), 'setCell').mockImplementationOnce(() => {
        throw new Error('EXPECTED_CELL_FAILURE');
      });
    } else {
      const snapshot = model.mathfield.snapshot.bind(model.mathfield);
      jest.spyOn(model.mathfield, 'snapshot').mockImplementationOnce(() => {
        snapshot();
        throw new Error('EXPECTED_SNAPSHOT_FAILURE');
      });
    }
    expect(() => continueAlignedRow(model)).toThrow('EXPECTED_');
    expect(model.getState()).toEqual(before);
    expect(model.silenceNotifications).toBe(false);
    expect(history.canUndo()).toBe(false);
    expect(history.canRedo()).toBe(true);
    expect(history.redo()).toBe(true);
    expect(rows(array())).toHaveLength(3);
  }
);

test('a logical step needs no inner relation on either side', () => {
  const { model, history } = setup();
  model.root.body = parseLatex('x\\iff y');
  model.position = model.offsetOf(model.root.body!.at(-1)!);
  history.reset();
  history.snapshot();
  const before = structuredClone(model.getState());
  expect(continueAlignedRow(model)).toBe(true);
  expect(rows(model.root.body![1] as ArrayAtom)).toEqual([
    ['x', '\\iff y'],
    ['', '\\iff'],
  ]);
  expect(model.parentCell).toEqual([1, 1]);
  expect(history.undo()).toBe(true);
  expect(model.getState()).toEqual(before);
});

test('natural root iff keeps its right proposition intact until explicit descent', () => {
  const { model, history } = setup();
  model.root.body = parseLatex('x^2=16\\iff |x|=\\sqrt{16}');
  const original = model.root.body!.filter((a) => a.type !== 'first');
  model.position = model.offsetOf(original.at(-1)!);
  history.reset();
  history.snapshot();
  const before = structuredClone(model.getState());
  expect(continueAlignedRow(model)).toBe(true);
  const a = model.root.body![1] as ArrayAtom;
  expect(a).toBeInstanceOf(ArrayAtom);
  expect(a.rowCount).toBe(2);
  expect(a.colCount).toBe(2);
  expect(
    a.rows[0].flatMap((c) => c!.filter((a) => a.type !== 'first'))
  ).toEqual(original);
  expect(model.parentCell).toEqual([1, 1]);
  expect(a.getCell(1, 1)![1].command).toBe('\\iff');
  expect(history.undo()).toBe(true);
  expect(model.getState()).toEqual(before);
  expect(history.redo()).toBe(true);
  expect(moveAlignedContinuation(model, 'deeper')).toBe(true);
  const descended = model.root.body![1] as ArrayAtom;
  expect(descended.colCount).toBe(4);
  expect(descended.getCell(0, 3)![1].command).toBe('=');
  expect(model.parentCell).toEqual([1, 3]);
  expect(backspaceAlignedRow(model)).toBe(true);
  expect(backspaceAlignedRow(model)).toBe(true);
  expect(model.getState()).toEqual(before);
});

test.each([
  'x+',
  'x+\\iff y',
  'x=1\\iff y=',
  'x=1\\iff y=+',
  'x=1\\iff y=\\sqrt{}',
  'x=1\\iff y=2\\iff z=',
  'x=1\\iff y=2\\implies z=3\\iff t=4\\implies u=5',
  'x=1\\iff y\\to z',
])(
  'natural inference abstains on partial/unsupported/ambiguous root %s',
  (source) => {
    const { model, history } = setup();
    model.root.body = parseLatex(source);
    model.position = model.offsetOf(model.root.body!.at(-1)!);
    history.reset();
    history.snapshot();
    const before = structuredClone(model.getState());
    expect(continueAlignedRow(model)).toBe(false);
    expect(model.getState()).toEqual(before);
    expect(history.canUndo()).toBe(false);
  }
);

test('natural inference honors veto, locked callback, selection and failed transaction', () => {
  for (const kind of ['veto', 'lock', 'selection', 'failure']) {
    const { model, history } = setup();
    model.root.body = parseLatex('x=1\\iff y=2');
    model.position = model.offsetOf(model.root.body!.at(-1)!);
    history.reset();
    history.snapshot();
    if (kind === 'selection') model.selection = [1, model.position];
    const before = structuredClone(model.getState());
    if (kind === 'veto') model.contentWillChange = jest.fn(() => false);
    if (kind === 'lock') {
      model.contentWillChange = jest.fn(() => {
        Object.defineProperty(model.mathfield, 'isSelectionEditable', {
          value: false,
        });
        return true;
      });
    }
    if (kind === 'failure') {
      jest.spyOn(model.mathfield, 'snapshot').mockImplementationOnce(() => {
        throw Error('EXPECTED_SNAPSHOT_FAILURE');
      });
      expect(() => continueAlignedRow(model)).toThrow(
        'EXPECTED_SNAPSHOT_FAILURE'
      );
    } else expect(continueAlignedRow(model)).toBe(false);
    expect(model.getState()).toEqual(before);
    expect(history.canUndo()).toBe(false);
  }
});

test('mid-cell split retains original comment, moves suffix and later math cells, with one native history step', () => {
  const { model, history, array } = setup(
    '\\begin{alignedat}{3}a&=b+c&d&=e&&\\text{Keep Ω}\\\\f&=g&h&=i&&\\text{Other}\\end{alignedat}'
  );
  const original = rows(array()),
    cell = array().getCell(0, 1)!;
  model.position = model.offsetOf(cell[2]);
  history.reset();
  history.snapshot();
  const before = structuredClone(model.getState());
  expect(splitAlignedRow(model)).toBe(true);
  expect(rows(array())).toEqual([
    [original[0][0], '=b', '', '', original[0][4], original[0][5]],
    ['', '=+c', original[0][2], original[0][3], '', ''],
    original[1],
  ]);
  expect(array().generatedContinuation).toBeUndefined();
  expect(model.parentCell).toEqual([1, 1]);
  expect(model.at(model.position).value).toBe('=');
  const after = structuredClone(model.getState());
  expect(history.undo()).toBe(true);
  expect(model.getState()).toEqual(before);
  expect(history.canUndo()).toBe(false);
  expect(history.redo()).toBe(true);
  expect(model.getState()).toEqual(after);
  expect(backspaceAlignedRow(model)).toBe(false);
});

test('split moves a nested matrix as one atom, preserves math-only final cells and rejects inner matrix cuts', () => {
  const { model, history, array } = setup(
    '\\begin{alignedat}{2}a&=b+c&d&=\\begin{pmatrix}1&2\\end{pmatrix}\\end{alignedat}'
  );
  const nested = array().getCell(0, 3)![2] as ArrayAtom;
  const before = structuredClone(nested.toJson());
  model.position = model.offsetOf(nested.getCell(0, 0)![1]);
  expect(splitAlignedRow(model)).toBe(false);
  expect(history.canUndo()).toBe(false);
  model.position = model.offsetOf(array().getCell(0, 1)![2]);
  expect(splitAlignedRow(model)).toBe(true);
  expect(array().getCell(1, 3)![2]).toBe(nested);
  expect(nested.toJson()).toEqual(before);
  expect(array().getCell(1, 2)![1].value).toBe('d');
  expect(array().getCell(0, 3)).toHaveLength(1);
});

test.each([
  'veto',
  'lock',
  'selection',
  'cell-end',
  'mixed-comment',
  'snapshot',
])(
  'split %s refusal or failure preserves content, selection and history',
  (kind) => {
    const source =
      kind === 'mixed-comment'
        ? '\\begin{alignedat}{2}a&=b+c&&=d\\text{Mixed}\\end{alignedat}'
        : '\\begin{alignedat}{2}a&=b+c&&\\text{Keep}\\end{alignedat}';
    const { model, history, array } = setup(source);
    const cell = array().getCell(0, 1)!;
    model.position = model.offsetOf(
      kind === 'cell-end' ? cell.at(-1)! : cell[2]
    );
    if (kind === 'selection')
      model.selection = [model.position, model.position + 1];
    const before = structuredClone(model.getState());
    if (kind === 'veto') model.contentWillChange = jest.fn(() => false);
    if (kind === 'lock') {
      model.contentWillChange = jest.fn(() => {
        Object.defineProperty(model.mathfield, 'isSelectionEditable', {
          value: false,
        });
        return true;
      });
    }
    if (kind === 'snapshot') {
      jest.spyOn(model.mathfield, 'snapshot').mockImplementationOnce(() => {
        throw Error('EXPECTED_SNAPSHOT_FAILURE');
      });
      expect(() => splitAlignedRow(model)).toThrow('EXPECTED_SNAPSHOT_FAILURE');
    } else expect(splitAlignedRow(model)).toBe(false);
    expect(model.getState()).toEqual(before);
    expect(history.canUndo()).toBe(false);
  }
);

test('completed logical operand remains whole when Enter repeats its logical axis', () => {
  const { model, history } = setup();
  model.root.body = parseLatex('x=1\\iff y=2');
  model.position = model.offsetOf(model.root.body!.at(-1)!);
  expect(continueAlignedRow(model)).toBe(true);
  const array = model.root.body![1] as ArrayAtom;
  const logical = array.getCell(1, 1)![1];
  const operand = parseLatex('z=3');
  array.setCell(1, 1, [logical, ...operand]);
  model.position = model.offsetOf(operand.at(-1)!);
  history.reset();
  history.snapshot();
  const before = structuredClone(model.getState());
  expect(continueAlignedRow(model)).toBe(true);
  expect(array.colCount).toBe(2);
  expect(array.getCell(1, 1)!.slice(1)).toEqual([logical, ...operand]);
  expect(model.parentCell).toEqual([2, 1]);
  expect(array.generatedContinuation!.returnAxisCol).toBe(1);
  expect(backspaceAlignedRow(model)).toBe(true);
  expect(backspaceAlignedRow(model)).toBe(true);
  expect(model.parentCell).toEqual([1, 1]);
  expect(model.at(model.position)).toBe(operand.at(-1));
  expect(history.undo()).toBe(true);
  expect(history.undo()).toBe(true);
  expect(history.undo()).toBe(true);
  expect(model.getState()).toEqual(before);
});

test('explicit outer group navigation preserves chosen row, source and native history', () => {
  const { model, history, array, select } = setup();
  select(1, 1);
  const before = structuredClone(model.getState().content);
  expect(moveAlignmentGroup(model, 'next')).toBe(true);
  expect(model.parentCell).toEqual([1, 2]);
  expect(moveAlignmentGroup(model, 'next')).toBe(false);
  expect(moveAlignmentGroup(model, 'previous')).toBe(true);
  expect(model.parentCell).toEqual([1, 0]);
  expect(moveAlignmentGroup(model, 'previous')).toBe(false);
  expect(model.getState().content).toEqual(before);
  expect(history.canUndo()).toBe(false);
  model.mode = 'text';
  const textContext = structuredClone(model.getState());
  expect(moveAlignmentGroup(model, 'next')).toBe(false);
  expect(model.getState()).toEqual(textContext);
  model.mode = 'math';
  model.position = model.offsetOf(array().getCell(1, 1)!.at(-1)!);
  expect(continueAlignedRow(model)).toBe(true);
  const pending = structuredClone(model.getState());
  expect(moveAlignmentGroup(model, 'previous')).toBe(false);
  expect(model.getState()).toEqual(pending);
});

test('native rich paste has one reversible history step and does not import transient provenance', () => {
  const source = setup();
  source.model.position = source.model.offsetOf(
    source.array().getCell(0, 1)!.at(-1)!
  );
  expect(continueAlignedRow(source.model)).toBe(true);
  const sourceState = structuredClone(source.model.getState());
  const json = JSON.stringify(
    source.model.root
      .body!.filter((a) => a.type !== 'first')
      .map((a) => a.toJson())
  );
  const target = setup();
  target.model.root.body = [];
  target.model.position = 0;
  target.history.reset();
  target.history.snapshot();
  Object.defineProperty(target.model.mathfield, 'isSelectionEditable', {
    value: true,
  });
  const before = structuredClone(target.model.getState());
  const data = {
    getData: (type: string) =>
      type === 'application/json+mathlive' ? json : '',
  } as DataTransfer;
  expect(new MathModeEditor().onPaste(target.model.mathfield, data)).toBe(true);
  const after = structuredClone(target.model.getState());
  const imported = target.model.root.body![1] as ArrayAtom;
  expect(rows(imported)).toEqual(rows(source.array()));
  expect(imported.generatedContinuation).toBeUndefined();
  expect(source.model.getState()).toEqual(sourceState);
  expect(target.history.undo()).toBe(true);
  expect(target.model.getState()).toEqual(before);
  expect(target.history.canUndo()).toBe(false);
  expect(target.history.redo()).toBe(true);
  expect(target.model.getState()).toEqual(after);
});
test('failed native rich paste preserves the existing redo branch and exact original selection', () => {
  const target = setup();
  target.model.root.body = [];
  target.model.position = 0;
  target.history.reset();
  target.history.snapshot();
  target.model.root.body = parseLatex('z');
  target.model.position = target.model.lastOffset;
  target.history.snapshot();
  expect(target.history.undo()).toBe(true);
  Object.defineProperty(target.model.mathfield, 'isSelectionEditable', {
    value: true,
  });
  const before = structuredClone(target.model.getState()),
    snapshot = target.model.mathfield.snapshot.bind(target.model.mathfield);
  jest.spyOn(target.model.mathfield, 'snapshot').mockImplementationOnce(() => {
    snapshot();
    throw Error('EXPECTED_PASTE_SNAPSHOT_FAILURE');
  });
  const data = {
    getData: (type: string) =>
      type === 'application/json+mathlive' ? JSON.stringify(['a']) : '',
  } as DataTransfer;
  expect(() =>
    new MathModeEditor().onPaste(target.model.mathfield, data)
  ).toThrow('EXPECTED_PASTE_SNAPSHOT_FAILURE');
  expect(target.model.getState()).toEqual(before);
  expect(target.history.canRedo()).toBe(true);
  expect(target.history.redo()).toBe(true);
  expect(Atom.serialize(target.model.root.body!, {})).toBe('z');
});

// Owner's 2026-12-11 native editing requirement supersedes the earlier
// worker-authored x=1 abstention. Preserve all incomplete/ambiguous negatives.
test.each(['x=1', 'x<2', 'x\\le 2', 'x\\ne 0', '\\frac{x}{2}=1', 'x^2=16'])(
  'natural relation %s preserves actual atoms, one history step and original cancellation anchor',
  (source) => {
    const { model, history } = setup();
    model.root.body = parseLatex(source);
    const original = model.root.body!.filter((a) => a.type !== 'first');
    model.position = model.offsetOf(original.at(-1)!);
    history.reset();
    history.snapshot();
    const before = structuredClone(model.getState());
    expect(continueAlignedRow(model)).toBe(true);
    const array = model.root.body![1] as ArrayAtom;
    expect(array).toBeInstanceOf(ArrayAtom);
    expect(array.colCount).toBe(2);
    expect(array.rowCount).toBe(2);
    const firstRow = array.rows[0].flatMap((c) =>
      c!.filter((a) => a.type !== 'first')
    );
    expect(firstRow).toHaveLength(original.length);
    original.forEach((a, i) => expect(firstRow[i]).toBe(a));
    expect(model.parentCell).toEqual([1, 1]);
    expect(array.getCell(1, 1)![1].toJson()).toEqual(
      array.getCell(0, 1)![1].toJson()
    );
    expect(history.undo()).toBe(true);
    expect(model.getState()).toEqual(before);
    expect(history.canUndo()).toBe(false);
    expect(history.redo()).toBe(true);
    expect(backspaceAlignedRow(model)).toBe(true);
    expect(backspaceAlignedRow(model)).toBe(true);
    expect(model.getState()).toEqual(before);
  }
);

test('natural implication is a separate logical family with native descent and cancellation', () => {
  const { model, history } = setup();
  model.root.body = parseLatex('x=1\\implies y=2');
  model.position = model.offsetOf(model.root.body!.at(-1)!);
  history.reset();
  history.snapshot();
  const before = structuredClone(model.getState());
  expect(continueAlignedRow(model)).toBe(true);
  let array = model.root.body![1] as ArrayAtom;
  expect(array.getCell(1, 1)![1].command).toBe('\\implies');
  expect(replaceAlignedPrefix(model, '\\iff')).toBe(false);
  expect(moveAlignedContinuation(model, 'deeper')).toBe(true);
  expect(model.parentCell).toEqual([1, 3]);
  expect(array.getCell(1, 3)![1].value).toBe('=');
  expect(backspaceAlignedRow(model)).toBe(true);
  expect(backspaceAlignedRow(model)).toBe(true);
  expect(model.getState()).toEqual(before);
  expect(history.undo()).toBe(true);
  array = model.root.body![1] as ArrayAtom;
  expect(array.generatedContinuation?.lanePrefixes?.[0].prefix.command).toBe(
    '\\implies'
  );
});

test('native implication prefix requires its real relation glyph and does not accept a spoofed command', () => {
  expect(
    isContinuationPrefixJson({ type: 'mrel', command: '\\implies', value: '⟹' })
  ).toBe(true);
  expect(
    isContinuationPrefixJson({ type: 'mrel', command: '\\implies', value: 'x' })
  ).toBe(false);
  expect(
    isContinuationPrefixJson({ type: 'mord', command: '\\implies', value: '⟹' })
  ).toBe(false);
});

const naturalSystems = [
  [
    '\\begin{cases}x+y=5\\\\x-y=1\\end{cases}',
    '\\begin{cases}2x=6\\\\x-y=1\\end{cases}',
  ],
  [
    '\\left\\{\\begin{array}{rcl}x+y&=&5\\\\x-y&=&1\\end{array}\\right.',
    '\\left\\{\\begin{array}{rcl}2x&=&6\\\\x-y&=&1\\end{array}\\right.',
  ],
];
test.each(naturalSystems)(
  'natural system propositions remain whole native subtrees: %s',
  (left, right) => {
    const { model, history } = setup();
    model.root.body = parseLatex(left + '\\iff' + right);
    const original = model.root.body!.filter((a) => a.type !== 'first');
    model.position = model.offsetOf(original.at(-1)!);
    history.reset();
    history.snapshot();
    const before = structuredClone(model.getState());
    expect(continueAlignedRow(model)).toBe(true);
    const array = model.root.body![1] as ArrayAtom;
    expect(array.colCount).toBe(2);
    expect(array.rowCount).toBe(2);
    const first = array.rows[0].flatMap((c) =>
      c!.filter((a) => a.type !== 'first')
    );
    expect(first).toHaveLength(original.length);
    first.forEach((a, i) => expect(a).toBe(original[i]));
    expect(array.getCell(1, 1)![1].command).toBe('\\iff');
    expect(model.parentCell).toEqual([1, 1]);
    expect(history.undo()).toBe(true);
    expect(model.getState()).toEqual(before);
    expect(history.redo()).toBe(true);
    expect(backspaceAlignedRow(model)).toBe(true);
    expect(backspaceAlignedRow(model)).toBe(true);
    expect(model.getState()).toEqual(before);
  }
);
test.each([
  '\\begin{cases}x=\\\\y=2\\end{cases}\\iff\\begin{cases}x=1\\\\y=2\\end{cases}',
  '\\begin{cases}x+1\\\\y=2\\end{cases}\\iff\\begin{cases}x=1\\\\y=2\\end{cases}',
  '\\begin{cases}x=1\\\\y=2\\end{cases}\\iff\\begin{cases}x=\\\\y=2\\end{cases}',
])(
  'incomplete natural system is preserved without inferred outer rows: %s',
  (source) => {
    const { model, history } = setup();
    model.root.body = parseLatex(source);
    model.position = model.offsetOf(model.root.body!.at(-1)!);
    history.reset();
    history.snapshot();
    const before = structuredClone(model.getState());
    expect(continueAlignedRow(model)).toBe(false);
    expect(model.getState()).toEqual(before);
    expect(history.canUndo()).toBe(false);
  }
);

test.each([
  '\\begin{cases}x=1\\\\y=2',
  '\\begin{array}{rcl}x&=&1\\\\y&=&2',
  '\\begin{cases}x=1\\end{array}',
])('incomplete system source stays recoverable and diagnosed: %s', (source) => {
  const atoms = parseLatex(source);
  expect(Atom.serialize(atoms, { defaultMode: 'math' })).toBe(source);
  expect(atoms.some((a) => a.type === 'error')).toBe(true);
  expect(
    validateLatex(Atom.serialize(atoms, { defaultMode: 'math' })).some(
      (e) => e.code === 'unbalanced-environment'
    )
  ).toBe(true);
});

test('a later equation remains in a declared logical lane even without a separate algebraic pair', () => {
  const { model, history, array } = setup(
    '\\begin{alignedat}{1}\\begin{cases}x=1\\\\y=2\\end{cases}&\\iff\\begin{cases}x=3\\\\y=4\\end{cases}\\\\&\\iff z=3\\end{alignedat}'
  );
  model.position = model.offsetOf(array().getCell(1, 1)!.at(-1)!);
  history.reset();
  history.snapshot();
  const before = structuredClone(model.getState());
  const jsonRows = () => {
    const result: unknown[][] = [];
    for (const row of array().rows)
      result.push(row.map((cell) => cell!.map((a) => a.toJson())));
    return result;
  };
  const first = jsonRows();
  expect(continueAlignedRow(model)).toBe(true);
  expect(array().colCount).toBe(2);
  expect(array().rowCount).toBe(3);
  expect(jsonRows().slice(0, 2)).toEqual(first);
  expect(array().getCell(2, 1)![1].command).toBe('\\iff');
  expect(model.parentCell).toEqual([2, 1]);
  expect(history.undo()).toBe(true);
  expect(model.getState()).toEqual(before);
});

test('empty generated root cancellation restores prior native relation caret without deleting authored cells', () => {
  const { model, history, array } = setup(
    '\\begin{alignedat}{2}123456a&\\iff b&c&=d\\end{alignedat}'
  );
  model.position = model.offsetOf(array().getCell(0, 3)!.at(-1)!);
  const before = structuredClone(model.getState());
  expect(continueAlignedRow(model)).toBe(true);
  expect(moveAlignedContinuation(model, 'parent')).toBe(true);
  expect(moveAlignedContinuation(model, 'parent')).toBe(true);
  const pending = structuredClone(model.getState());
  expect(array().generatedContinuation?.root).toBe(true);
  expect(backspaceAlignedRow(model)).toBe(true);
  expect(model.getState()).toEqual(before);
  expect(history.undo()).toBe(true);
  expect(model.getState()).toEqual(pending);
  expect(history.redo()).toBe(true);
  expect(model.getState()).toEqual(before);
});

function authoredRootSetup() {
  const state = setup('\\begin{alignedat}{1}x&=1\\\\y=2&\\end{alignedat}');
  state.model.position = state.model.offsetOf(
    state.array().getCell(1, 0)!.at(-1)!
  );
  state.history.reset();
  state.history.snapshot();
  return state;
}
test('owner root policy preserves existing atoms and restores native root metadata through undo/redo', () => {
  const { model, history, array } = authoredRootSetup();
  const previous = array();
  const oldX = previous.getCell(0, 0)![1];
  const oldY = previous.getCell(1, 0)![1];
  const before = structuredClone(model.getState());
  expect(continueAlignedRow(model)).toBe(true);
  const board = array();
  expect(board.environmentName).toBe('array');
  expect(board.rowCount).toBe(3);
  expect(board.getCell(0, 0)![1]).toBe(previous);
  const next = board.getCell(1, 0)![1] as ArrayAtom;
  expect(previous.getCell(0, 0)![1]).toBe(oldX);
  expect(next.getCell(0, 0)![1]).toBe(oldY);
  expect(board.getCell(2, 0)!.map((a) => a.type)).toEqual(['first']);
  expect(model.parentCell).toEqual([2, 0]);
  const after = structuredClone(model.getState());
  expect(history.undo()).toBe(true);
  expect(model.getState()).toEqual(before);
  expect(history.redo()).toBe(true);
  expect(model.getState()).toEqual(after);
  expect(backspaceAlignedRow(model)).toBe(true);
  expect(array().rowCount).toBe(2);
  expect(model.at(model.position).value).toBe('2');
  expect(history.undo()).toBe(true);
  expect(model.getState()).toEqual(after);
  expect(continueAlignedRow(model)).toBe(false);
});
test('one-column native root trailing empties survive JSON and LaTeX without placeholder markers', () => {
  const { model, array } = authoredRootSetup();
  expect(continueAlignedRow(model)).toBe(true);
  const json = JSON.parse(JSON.stringify(array().toJson()));
  const restored = fromJson(json) as ArrayAtom;
  expect(JSON.parse(JSON.stringify(restored.toJson()))).toEqual(json);
  expect(restored.rowCount).toBe(3);
  const source = Atom.serialize([restored], { defaultMode: 'math' });
  expect(source).not.toMatch(/\\(?:placeholder|phantom|square)/);
  expect(validateLatex(source)).toEqual([]);
  const fresh = parseLatex(source)[0] as ArrayAtom;
  expect(fresh.rowCount).toBe(3);
  expect(fresh.getCell(2, 0)!.map((a) => a.type)).toEqual(['first']);
});
test('malformed null root return target rejects provenance without losing native content', () => {
  const { model, array } = authoredRootSetup();
  expect(continueAlignedRow(model)).toBe(true);
  const json = JSON.parse(JSON.stringify(array().toJson()));
  json.generatedContinuation.returnTarget = null;
  let restored: ArrayAtom | undefined;
  expect(() => {
    restored = fromJson(json) as ArrayAtom;
  }).not.toThrow();
  expect(restored!.generatedContinuation).toBeUndefined();
  expect(JSON.parse(JSON.stringify(restored!.toJson().array))).toEqual(
    json.array
  );
});
test('root promotion carries the authored vertical boundary gap into the native root stack', () => {
  const { model, array } = authoredRootSetup();
  array().rowGaps = [{ dimension: 2, unit: 'em' }];
  array().isDirty = true;
  expect(continueAlignedRow(model)).toBe(true);
  expect(array().rowGaps[0]).toEqual({ dimension: 2, unit: 'em' });
  const source = Atom.serialize([array()], { defaultMode: 'math' });
  expect(source).toContain('[2 em]');
  expect(validateLatex(source)).toEqual([]);
});

test('root promotion preserves inherited and explicit descendant styles without invalidating literal comment source', () => {
  const { model, array } = setup(
    '\\begin{alignedat}{2}x&=1&&\\text{Keep}\\\\y=2&&&\\qquad\\text{Ω}\\end{alignedat}'
  );
  array().style = { color: 'red' };
  const y = array().getCell(1, 0)![1];
  y.applyStyle({ variant: 'double-struck' });
  const comment = array().getCell(1, 3)!;
  const before = comment.map((a) => a.toJson());
  model.position = model.offsetOf(array().getCell(1, 0)!.at(-1)!);
  expect(continueAlignedRow(model)).toBe(true);
  const group = array().getCell(1, 0)![1] as ArrayAtom;
  expect(group.style).toEqual({ color: 'red' });
  expect(group.getCell(0, 0)![1]).toBe(y);
  expect(y.style.variant).toBe('double-struck');
  expect(group.getCell(0, 3)!.map((a) => a.toJson())).toEqual(before);
});

test('root continuation veto and failed snapshot preserve source, logical selection and redo', () => {
  const { model, array, history } = authoredRootSetup();
  const before = structuredClone(model.getState());
  model.contentWillChange = jest.fn(() => false);
  expect(continueAlignedRow(model)).toBe(false);
  expect(model.getState()).toEqual(before);
  model.contentWillChange = jest.fn(() => true);
  model.mathfield.snapshot = () => {
    throw Error('ROOT_SNAPSHOT_FAILURE');
  };
  expect(() => continueAlignedRow(model)).toThrow('ROOT_SNAPSHOT_FAILURE');
  expect(model.getState()).toEqual(before);
  expect(array().environmentName).toBe('alignedat');
  expect(history.canUndo()).toBe(false);
  expect(history.canRedo()).toBe(false);
});

test('lazy relation descent eligibility is read-only and a failed pair edit rolls back source, selection and history', () => {
  const { model, history } = setup();
  model.root.body = parseLatex('x=1\\iff y=2');
  model.position = model.offsetOf(model.root.body!.at(-1)!);
  expect(continueAlignedRow(model)).toBe(true);
  history.reset();
  history.snapshot();
  const before = structuredClone(model.getState());
  expect(canMoveAlignedContinuation(model, 'deeper')).toBe(true);
  expect(model.getState()).toEqual(before);
  expect(history.canUndo()).toBe(false);
  const a = model.root.body![1] as ArrayAtom;
  jest.spyOn(a, 'setCell').mockImplementationOnce(() => {
    throw Error('EXPECTED_LAZY_PAIR_FAILURE');
  });
  expect(() => moveAlignedContinuation(model, 'deeper')).toThrow(
    'EXPECTED_LAZY_PAIR_FAILURE'
  );
  expect(model.getState()).toEqual(before);
  expect(history.canUndo()).toBe(false);
  expect(history.canRedo()).toBe(false);
});

test.each(['x=1', 'x=1\\iff y=2'])(
  'centered native exit keeps earlier atoms and blank rows through history and fresh import: %s',
  (source) => {
    const { model, history } = setup();
    model.root.body = parseLatex(source);
    const original = model.root.body!.slice(1);
    model.position = model.offsetOf(original.at(-1)!);
    expect(continueAlignedRow(model)).toBe(true);
    const before = structuredClone(model.getState());
    expect(canCenterAlignedContinuation(model)).toBe(true);
    expect(model.getState()).toEqual(before);
    expect(centerAlignedContinuation(model)).toBe(true);
    let board = model.root.body![1] as ArrayAtom;
    expect(board.isCenteredPropositionStack).toBe(true);
    const group = board.getCell(0, 0)![1] as ArrayAtom;
    expect(group.rowCount).toBe(1);
    expect(group.rows[0].flatMap((c) => c!.slice(1))).toEqual(original);
    expect(board.getCell(1, 0)).toHaveLength(1);
    expect(model.parentCell).toEqual([1, 0]);
    const centered = structuredClone(model.getState());
    expect(history.undo()).toBe(true);
    expect(model.getState()).toEqual(before);
    expect(history.redo()).toBe(true);
    expect(model.getState()).toEqual(centered);
    expect(continueAlignedRow(model)).toBe(true);
    board = model.root.body![1] as ArrayAtom;
    expect(board.rowCount).toBe(3);
    expect(model.parentCell).toEqual([2, 0]);
    expect(backspaceAlignedRow(model)).toBe(true);
    expect(model.parentCell).toEqual([1, 0]);
    const sourceWithBlank = Atom.serialize(model.root.body!, {});
    model.root.body = parseLatex(sourceWithBlank);
    board = model.root.body![1] as ArrayAtom;
    expect(board.isCenteredPropositionStack).toBe(true);
    expect(board.rowCount).toBe(2);
    model.position = model.offsetOf(board.getCell(1, 0)![0]);
    expect(backspaceAlignedRow(model)).toBe(true);
    expect((model.root.body![1] as ArrayAtom).rowCount).toBe(1);
    expect(model.at(model.position).value).toBe(
      source.endsWith('2') ? '2' : '1'
    );
  }
);

test('centering rejects a root array with authored siblings and preserves veto and failure history', () => {
  const { model, history } = setup(
    'u+\\begin{alignedat}{1}x&=1\\end{alignedat}'
  );
  const a = model.root.body!.find((a) => a.type === 'array') as ArrayAtom;
  model.position = model.offsetOf(a.getCell(0, 1)![2]);
  expect(continueAlignedRow(model)).toBe(true);
  const siblings = structuredClone(model.getState());
  expect(centerAlignedContinuation(model)).toBe(false);
  expect(model.getState()).toEqual(siblings);
  model.root.body = parseLatex('x=1');
  model.position = model.offsetOf(
    model.root.body![model.root.body!.length - 1]
  );
  expect(continueAlignedRow(model)).toBe(true);
  history.reset();
  history.snapshot();
  const before = structuredClone(model.getState());
  model.contentWillChange = jest.fn(() => false);
  expect(centerAlignedContinuation(model)).toBe(false);
  expect(model.getState()).toEqual(before);
  expect(history.canUndo()).toBe(false);
  model.contentWillChange = jest.fn(() => true);
  jest.spyOn(model.mathfield, 'snapshot').mockImplementationOnce(() => {
    throw Error('EXPECTED_CENTER_FAILURE');
  });
  expect(() => centerAlignedContinuation(model)).toThrow(
    'EXPECTED_CENTER_FAILURE'
  );
  expect(model.getState()).toEqual(before);
  expect(history.canUndo()).toBe(false);
  model.root.body = parseLatex('\\begin{array}{c}\\\\\\end{array}');
  const board = model.root.body![1] as ArrayAtom;
  model.position = model.offsetOf(board.getCell(0, 0)![0]);
  expect(canMoveAlignedContinuation(model, 'deeper')).toBe(false);
});

test('immediate centered Tab restores the chosen first relation symbol through native history', () => {
  const { model, history } = setup();
  model.root.body = parseLatex('x=1');
  model.position = model.offsetOf(model.root.body![3]);
  expect(continueAlignedRow(model)).toBe(true);
  expect(replaceAlignedPrefix(model, '<')).toBe(true);
  expect(centerAlignedContinuation(model)).toBe(true);
  const before = structuredClone(model.getState());
  expect(moveAlignedContinuation(model, 'deeper')).toBe(true);
  const group = model.root.body![1] as ArrayAtom;
  expect(group.getCell(1, 1)![1].value).toBe('<');
  expect(group.generatedContinuation!.lanePrefixes![0].prefix).toMatchObject({
    value: '<',
  });
  const after = structuredClone(model.getState());
  expect(history.undo()).toBe(true);
  expect(model.getState()).toEqual(before);
  expect(history.redo()).toBe(true);
  expect(model.getState()).toEqual(after);
});

test('Backspace hoists only exhausted single-row centered layout and retains exact native history', () => {
  const { model, history } = setup(
    '\\begin{array}{c}\\begin{alignedat}{1}x=1&\\end{alignedat}\\end{array}'
  );
  const board = model.root.body![1] as ArrayAtom;
  const group = board.getCell(0, 0)![1] as ArrayAtom;
  const original = group.getCell(0, 0)!.slice(1);
  model.position = model.offsetOf(group.getCell(0, 1)![0]);
  history.reset();
  history.snapshot();
  const before = structuredClone(model.getState());
  expect(backspaceAlignedRow(model)).toBe(true);
  expect(board.getCell(0, 0)!.slice(1)).toEqual(original);
  expect(model.at(model.position)).toBe(original[original.length - 1]);
  const after = structuredClone(model.getState());
  expect(history.undo()).toBe(true);
  expect(model.getState()).toEqual(before);
  expect(history.redo()).toBe(true);
  expect(model.getState()).toEqual(after);
});

test.each([
  '\\begin{alignedat}{1}x=1&\\end{alignedat}',
  '\\begin{array}{c}\\begin{pmatrix}x&\\end{pmatrix}\\end{array}',
  '\\begin{array}{c}\\begin{alignedat}{2}x=1&&&y\\end{alignedat}\\end{array}',
  '\\begin{array}{c}\\begin{alignedat}{1}x=1&\\\\y&=2\\end{alignedat}\\end{array}',
])(
  'empty-cell boundary refuses unrelated/nonempty/multirow source without mutation: %s',
  (source) => {
    const { model, history } = setup(source);
    const group = model.root.children.find(
      (a) => a.type === 'array' && (a as ArrayAtom).environmentName !== 'array'
    ) as ArrayAtom;
    model.position = model.offsetOf(group.getCell(0, 1)![0]);
    history.reset();
    history.snapshot();
    const before = structuredClone(model.getState());
    expect(backspaceAlignedRow(model)).toBe(false);
    expect(model.getState()).toEqual(before);
    expect(history.canUndo()).toBe(false);
  }
);

test.each(['veto', 'snapshot', 'readonly'])(
  'exhausted centered boundary preserves source, selection and history on %s',
  (kind) => {
    const { model, history } = setup(
      '\\begin{array}{c}\\begin{alignedat}{1}x=1&\\end{alignedat}\\end{array}'
    );
    const board = model.root.body![1] as ArrayAtom;
    const group = board.getCell(0, 0)![1] as ArrayAtom;
    model.position = model.offsetOf(group.getCell(0, 1)![0]);
    history.reset();
    history.snapshot();
    const before = structuredClone(model.getState());
    if (kind === 'readonly') model.mathfield.isSelectionEditable = false;
    if (kind === 'veto') model.contentWillChange = jest.fn(() => false);
    if (kind === 'snapshot') {
      jest.spyOn(model.mathfield, 'snapshot').mockImplementationOnce(() => {
        throw Error('EXPECTED_BOUNDARY_FAILURE');
      });
      expect(() => backspaceAlignedRow(model)).toThrow(
        'EXPECTED_BOUNDARY_FAILURE'
      );
    } else expect(backspaceAlignedRow(model)).toBe(false);
    expect(model.getState()).toEqual(before);
    expect(history.canUndo()).toBe(false);
    expect(history.canRedo()).toBe(false);
  }
);

test('last empty centered root wrapper clears without losing its native undo selection', () => {
  const { model, history } = setup();
  const board = new ArrayAtom('array', [[[]]], [], {
    columns: [{ align: 'c' }],
    preserveRows: true,
  });
  model.root.body = [board];
  model.position = model.offsetOf(board.getCell(0, 0)![0]);
  history.reset();
  history.snapshot();
  const before = structuredClone(model.getState());
  expect(backspaceAlignedRow(model)).toBe(true);
  expect(Atom.serialize(model.root.body!, {})).toBe('');
  expect(model.position).toBe(0);
  const after = structuredClone(model.getState());
  expect(history.undo()).toBe(true);
  expect(model.getState()).toEqual(before);
  expect(history.redo()).toBe(true);
  expect(model.getState()).toEqual(after);
});

test.each(['a=b=c', 'a<b\\le c', 'x=1\\iff a=b=c'])(
  'owner last-relation path preserves actual chain atoms and explicit deeper target: %s',
  (source) => {
    const { model, history } = setup();
    model.root.body = parseLatex(source);
    const original = model.root.body!.slice(1);
    model.position = model.offsetOf(original[original.length - 1]);
    history.reset();
    history.snapshot();
    const before = structuredClone(model.getState());
    expect(continueAlignedRow(model)).toBe(true);
    const group = model.root.body![1] as ArrayAtom;
    expect(group.rows[0].flatMap((c) => c!.slice(1))).toEqual(original);
    if (source.includes('iff'))
      expect(moveAlignedContinuation(model, 'deeper')).toBe(true);
    const col = source.includes('iff') ? 3 : 1;
    expect(model.parentCell).toEqual([1, col]);
    const prefix = group.getCell(1, col)![1];
    expect(prefix.value).toBe(source.includes('le') ? '≤' : '=');
    if (source.includes('iff')) expect(history.undo()).toBe(true);
    expect(history.undo()).toBe(true);
    expect(model.getState()).toEqual(before);
  }
);

test.each([
  'a=b=c=d=e=f=g=h=i=j',
  'a==b',
  'a\\approx b=c',
  'a'.repeat(130) + '=b=c',
])(
  'relation chain boundary preserves unsupported/partial/overflow source and history: %s',
  (source) => {
    const { model, history } = setup();
    model.root.body = parseLatex(source);
    model.position = model.offsetOf(
      model.root.body![model.root.body!.length - 1]
    );
    history.reset();
    history.snapshot();
    const before = structuredClone(model.getState());
    expect(continueAlignedRow(model)).toBe(false);
    expect(model.getState()).toEqual(before);
    expect(history.canUndo()).toBe(false);
    expect(history.canRedo()).toBe(false);
  }
);

describe.each(['auto' as const, true])('continuation mode %s', (mode) => {
  test.each([
    'x=',
    '=1',
    '=',
    '<',
    'x<',
    'x\\iff',
    '\\iff x',
    '\\iff',
    '\\approx',
  ])('automatic continuation requires at least one operand: %s', (source) => {
    const { model, history } = setup();
    model.mathfield.options = {
      ...model.mathfield.options,
      experimentalRowContinuation: mode,
    };
    model.root.body = parseLatex(source);
    model.position = model.lastOffset;
    history.reset();
    history.snapshot();
    const before = structuredClone(model.getState());
    if (['=', '<', '\\iff', '\\approx'].includes(source)) {
      expect(canContinueAlignedRow(model)).toBe(false);
      expect(continueAlignedRow(model)).toBe(false);
      expect(model.getState()).toEqual(before);
      expect(history.canUndo()).toBe(false);
      return;
    }
    const original = model.root.body!.slice(1);
    expect(canContinueAlignedRow(model)).toBe(true);
    expect(continueAlignedRow(model)).toBe(true);
    const group = model.root.body![1] as ArrayAtom;
    expect(group.rows[0].flatMap((c) => c!.slice(1))).toEqual(original);
    expect(group.getCell(1, 1)![1].command).toBe(
      group.getCell(0, 1)![1].command
    );
    expect(continueAlignedRow(model)).toBe(false);
    expect(history.undo()).toBe(true);
    expect(model.getState()).toEqual(before);
  });
});

test('authored empty relation cell continues and preserves the original through one-step undo', () => {
  const { model, history, array } = setup(
    '\\begin{alignedat}{1}x&=\\end{alignedat}'
  );
  model.position = model.offsetOf(array().getCell(0, 1)![1]);
  history.reset();
  history.snapshot();
  const before = structuredClone(model.getState());
  expect(continueAlignedRow(model)).toBe(true);
  expect(array().rowCount).toBe(2);
  expect(model.parentCell).toEqual([1, 1]);
  expect(array().getCell(1, 1)![1].value).toBe('=');
  expect(history.undo()).toBe(true);
  expect(model.getState()).toEqual(before);
});

test('empty first cell of an exhausted root group hoists no invented math and preserves native undo', () => {
  const { model, history } = setup(
    '\\begin{array}{c}\\begin{alignedat}{1}&\\end{alignedat}\\end{array}'
  );
  const board = model.root.body![1] as ArrayAtom;
  const group = board.getCell(0, 0)![1] as ArrayAtom;
  model.position = model.offsetOf(group.getCell(0, 0)![0]);
  history.reset();
  history.snapshot();
  const before = structuredClone(model.getState());
  expect(backspaceAlignedRow(model)).toBe(true);
  expect(board.getCell(0, 0)).toHaveLength(1);
  expect(model.position).toBe(model.offsetOf(board.getCell(0, 0)![0]));
  expect(history.undo()).toBe(true);
  expect(model.getState()).toEqual(before);
});

test.each(['q+1', '\\frac{a}{b}'])(
  'operator-free whole mathematical expression creates a native centered root row without alignment cells: %s',
  (source) => {
    const { model, history } = setup();
    model.root.body = parseLatex(source);
    const original = model.root.body!.slice(1);
    model.position = model.offsetOf(original[original.length - 1]);
    history.reset();
    history.snapshot();
    const before = structuredClone(model.getState());
    expect(continueAlignedRow(model)).toBe(true);
    const board = model.root.body![1] as ArrayAtom;
    expect(board.isCenteredPropositionStack).toBe(true);
    expect(board.rowCount).toBe(2);
    expect(board.getCell(0, 0)!.slice(1)).toEqual(original);
    expect(board.getCell(1, 0)).toHaveLength(1);
    expect(model.parentCell).toEqual([1, 0]);
    expect(history.undo()).toBe(true);
    expect(model.getState()).toEqual(before);
  }
);

test.each(['q+1', 'y=2'])(
  'centered mathematical root retains its actual row atoms on Enter without unused alignedat scaffolding: %s',
  (source) => {
    const { model, history } = setup(
      '\\begin{array}{c}x=1\\\\' + source + '\\end{array}'
    );
    const board = model.root.body![1] as ArrayAtom;
    const original = board.getCell(1, 0)!.slice(1);
    model.position = model.offsetOf(original[original.length - 1]);
    history.reset();
    history.snapshot();
    const before = structuredClone(model.getState());
    expect(continueAlignedRow(model)).toBe(true);
    expect(board.getCell(1, 0)!.slice(1)).toEqual(original);
    expect(board.getCell(2, 0)).toHaveLength(1);
    expect(model.root.children.filter((a) => a.type === 'array')).toHaveLength(
      1
    );
    expect(history.undo()).toBe(true);
    expect(model.getState()).toEqual(before);
  }
);

test('native gathered placeholder insertion keeps native selection behavior and exact one-step history', () => {
  const { model, history, array } = setup(
    '\\begin{gathered}\\placeholder{}\\\\y=2\\end{gathered}'
  );
  const p = array().getCell(0, 0)![1];
  model.setSelection(model.offsetOf(p) - 1, model.offsetOf(p));
  history.reset();
  history.snapshot();
  const before = structuredClone(model.getState());
  expect(addRowAfter(model)).toBe(true);
  expect(array().rowCount).toBe(3);
  expect(array().getCell(0, 0)).toHaveLength(1);
  expect(array().getCell(1, 0)).toHaveLength(1);
  expect(model.parentCell).toEqual([1, 0]);
  const after = structuredClone(model.getState());
  expect(history.undo()).toBe(true);
  expect(model.getState()).toEqual(before);
  expect(history.canUndo()).toBe(false);
  expect(history.redo()).toBe(true);
  expect(model.getState()).toEqual(after);
});

test('root row commands reject an inner fraction placeholder without crossing its boundary', () => {
  const { model, history } = setup(
    '\\begin{gathered}\\frac{\\placeholder{}}{b}\\\\y=2\\end{gathered}'
  );
  const p = model.root.children.find((a) => a.type === 'placeholder')!;
  model.setSelection(model.offsetOf(p) - 1, model.offsetOf(p));
  history.reset();
  history.snapshot();
  const before = structuredClone(model.getState());
  expect(addRowAfter(model)).toBe(false);
  expect(model.getState()).toEqual(before);
  expect(history.canUndo()).toBe(false);
});

// Native shortcut entry must not acquire inferred continuation semantics.
test.each(['P\\land Q', 'P\\lor Q', 'P\\&\\&Q'])(
  'raw Boolean/ampersand shortcut retains native Enter and history: %s',
  (source) => {
    const { model, history } = setup();
    model.root.body = parseLatex(source);
    const last = model.root.body![model.root.body!.length - 1];
    model.position = model.offsetOf(last);
    history.reset();
    history.snapshot();
    const before = structuredClone(model.getState());
    expect(continueAlignedRow(model)).toBe(false);
    expect(model.getState()).toEqual(before);
    expect(history.canUndo()).toBe(false);
  }
);

for (const selected of [false, true]) {
  test(
    'centered root Enter splits native math at the actual boundary after deleting only its selection: ' +
      selected,
    () => {
      const { model, history, array } = setup(
        '\\begin{gathered}q+12\\\\z+3\\end{gathered}'
      );
      const original = array().getCell(0, 0)!.slice(1);
      const following = array().getCell(1, 0)!.slice(1);
      const q = model.offsetOf(original[0]);
      if (selected) model.setSelection(q, model.offsetOf(original[1]));
      else model.position = q;
      history.reset();
      history.snapshot();
      const before = structuredClone(model.getState());
      expect(splitAlignedRow(model)).toBe(true);
      expect(rows(array())).toEqual(
        selected ? [['q'], ['12'], ['z+3']] : [['q'], ['+12'], ['z+3']]
      );
      expect(array().getCell(0, 0)![1]).toBe(original[0]);
      expect(array().getCell(1, 0)!.slice(1)).toEqual(
        original.slice(selected ? 2 : 1)
      );
      expect(array().getCell(2, 0)!.slice(1)).toEqual(following);
      expect(model.position).toBe(model.offsetOf(array().getCell(1, 0)![0]));
      const after = structuredClone(model.getState());
      expect(history.undo()).toBe(true);
      expect(model.getState()).toEqual(before);
      expect(history.canUndo()).toBe(false);
      expect(history.redo()).toBe(true);
      expect(model.getState()).toEqual(after);
    }
  );
}

test('Backspace at a centered mathematical row start joins native content and keeps the join caret', () => {
  const { model, history, array } = setup(
    '\\begin{gathered}q+1\\\\\\frac{a}{b}\\\\z+3\\end{gathered}'
  );
  const left = array().getCell(0, 0)!.slice(1),
    right = array().getCell(1, 0)!.slice(1),
    tail = array().getCell(2, 0)!.slice(1);
  model.position = model.offsetOf(array().getCell(1, 0)![0]);
  history.reset();
  history.snapshot();
  const before = structuredClone(model.getState());
  expect(backspaceAlignedRow(model)).toBe(true);
  expect(array().rowCount).toBe(2);
  expect(array().getCell(0, 0)!.slice(1)).toEqual([...left, ...right]);
  expect(array().getCell(1, 0)!.slice(1)).toEqual(tail);
  expect(model.position).toBe(model.offsetOf(left.at(-1)!));
  const after = structuredClone(model.getState());
  expect(history.undo()).toBe(true);
  expect(model.getState()).toEqual(before);
  expect(history.canUndo()).toBe(false);
  expect(history.redo()).toBe(true);
  expect(model.getState()).toEqual(after);
});

for (const action of ['split', 'join'] as const) {
  test(
    'centered root ' + action + ' respects veto, read-only and stale selection',
    () => {
      const { model, history, array } = setup(
        '\\begin{gathered}q+12\\\\z+3\\end{gathered}'
      );
      const run = () =>
        action === 'split'
          ? splitAlignedRow(model)
          : backspaceAlignedRow(model);
      const cell = array().getCell(action === 'split' ? 0 : 1, 0)!;
      model.position = model.offsetOf(cell[action === 'split' ? 1 : 0]);
      history.reset();
      history.snapshot();
      const before = structuredClone(model.getState());
      (model.mathfield as any).isSelectionEditable = false;
      expect(run()).toBe(false);
      expect(model.getState()).toEqual(before);
      expect(history.canUndo()).toBe(false);
      (model.mathfield as any).isSelectionEditable = true;
      model.contentWillChange = jest.fn(() => false);
      expect(run()).toBe(false);
      expect(model.getState()).toEqual(before);
      expect(history.canUndo()).toBe(false);
      model.contentWillChange = jest.fn(() => {
        model.position = model.offsetOf(array().getCell(1, 0)!.at(-1)!);
        return true;
      });
      const source = latex(model.root);
      expect(run()).toBe(false);
      expect(latex(model.root)).toBe(source);
      expect(history.canUndo()).toBe(false);
    }
  );
}

test('root split and join refuse inner math boundaries and preserve absolute-start Backspace', () => {
  const { model, history, array } = setup(
    '\\begin{gathered}q+1\\\\\\frac{a}{b}\\end{gathered}'
  );
  const fraction = array().getCell(1, 0)![1];
  const inside = fraction.children.find((a) => a.value === 'a')!;
  model.position = model.offsetOf(inside);
  history.reset();
  history.snapshot();
  const before = structuredClone(model.getState());
  expect(splitAlignedRow(model)).toBe(false);
  expect(backspaceAlignedRow(model)).toBe(false);
  expect(model.getState()).toEqual(before);
  model.position = model.offsetOf(array().getCell(0, 0)![0]);
  const start = structuredClone(model.getState());
  expect(backspaceAlignedRow(model)).toBe(false);
  expect(model.getState()).toEqual(start);
  expect(history.canUndo()).toBe(false);
});

for (const action of ['split', 'delete'] as const) {
  for (const backward of [false, true]) {
    test(
      'root cross-row ' +
        action +
        ' retains only unselected fragments and exact selection history: ' +
        backward,
      () => {
        const { model, history, array } = setup(
          '\\begin{gathered}q+12\\\\middle\\\\z+3\\\\keep\\end{gathered}'
        );
        const left = array().getCell(0, 0)![1],
          right = array().getCell(2, 0)!.slice(2),
          tail = array().getCell(3, 0)!.slice(1);
        const start = model.offsetOf(left),
          end = model.offsetOf(array().getCell(2, 0)![1]);
        model.setSelection(backward ? end : start, backward ? start : end);
        history.reset();
        history.snapshot();
        const before = structuredClone(model.getState());
        expect(
          action === 'split'
            ? splitAlignedRow(model)
            : backspaceAlignedRow(model)
        ).toBe(true);
        expect(rows(array())).toEqual(
          action === 'split' ? [['q'], ['+3'], ['keep']] : [['q+3'], ['keep']]
        );
        expect(array().getCell(0, 0)![1]).toBe(left);
        expect(
          array()
            .getCell(action === 'split' ? 1 : 0, 0)!
            .slice(action === 'split' ? 1 : 2)
        ).toEqual(right);
        expect(
          array()
            .getCell(action === 'split' ? 2 : 1, 0)!
            .slice(1)
        ).toEqual(tail);
        expect(model.position).toBe(
          model.offsetOf(action === 'split' ? array().getCell(1, 0)![0] : left)
        );
        const after = structuredClone(model.getState());
        expect(history.undo()).toBe(true);
        expect(model.getState()).toEqual(before);
        expect(history.canUndo()).toBe(false);
        expect(history.redo()).toBe(true);
        expect(model.getState()).toEqual(after);
      }
    );
  }
}

for (const action of ['split', 'join'] as const) {
  test(
    'root ' +
      action +
      ' rolls back native tree and logical selection if snapshot fails',
    () => {
      const { model, history, array } = setup(
        '\\begin{gathered}q+12\\\\z+3\\end{gathered}'
      );
      model.position = model.offsetOf(
        array().getCell(action === 'split' ? 0 : 1, 0)![
          action === 'split' ? 1 : 0
        ]
      );
      history.reset();
      history.snapshot();
      const before = structuredClone(model.getState());
      (model.mathfield as any).snapshot = () => {
        throw Error('ROOT_HISTORY_FAULT');
      };
      expect(() =>
        action === 'split' ? splitAlignedRow(model) : backspaceAlignedRow(model)
      ).toThrow('ROOT_HISTORY_FAULT');
      expect(model.getState()).toEqual(before);
      expect(history.canUndo()).toBe(false);
    }
  );
}

test('root cross-row editing refuses native inner endpoints and comment ownership that needs its separate policy', () => {
  const { model, history, array } = setup(
    '\\begin{gathered}\\frac{a}{b}\\\\q+1\\end{gathered}'
  );
  const a = array()
    .getCell(0, 0)![1]
    .children.find((a) => a.value === 'a')!;
  model.setSelection(
    model.offsetOf(a),
    model.offsetOf(array().getCell(1, 0)![1])
  );
  history.reset();
  history.snapshot();
  const before = structuredClone(model.getState());
  expect(splitAlignedRow(model)).toBe(false);
  expect(backspaceAlignedRow(model)).toBe(false);
  expect(model.getState()).toEqual(before);
  const commented = setup(
    '\\begin{gathered}\\begin{alignedat}{2}q&=1&&\\text{Keep}\\end{alignedat}\\\\z+3\\end{gathered}'
  );
  commented.model.position = commented.model.offsetOf(
    commented.array().getCell(1, 0)![0]
  );
  commented.history.reset();
  commented.history.snapshot();
  const exact = structuredClone(commented.model.getState());
  expect(backspaceAlignedRow(commented.model)).toBe(false);
  expect(commented.model.getState()).toEqual(exact);
  expect(commented.history.canUndo()).toBe(false);
});

for (const source of ['q+12', 'x=12', 'x=1\\iff y=23']) {
  test(
    'initial native mathematical input splits without reparsing or losing its suffix: ' +
      source,
    () => {
      const { model, history } = setup();
      model.root.body = parseLatex(source);
      const original = model.root.body!.slice(1);
      const at = original.length - 2;
      model.position = model.offsetOf(original[at]);
      history.reset();
      history.snapshot();
      const before = structuredClone(model.getState());
      expect(splitAlignedRow(model)).toBe(true);
      const board = model.root.body![1] as ArrayAtom;
      expect(board.rowCount).toBe(2);
      if (source === 'q+12') {
        expect(board.environmentName).toBe('gathered');
        expect(board.getCell(0, 0)!.slice(1)).toEqual(
          original.slice(0, at + 1)
        );
        expect(board.getCell(1, 0)!.slice(1)).toEqual(original.slice(at + 1));
      } else {
        expect(board.environmentName).toBe('alignedat');
        expect(board.colCount).toBe(2);
        const prefixIndex = original.findIndex((a) =>
          source.includes('iff') ? a.command === '\\iff' : a.value === '='
        );
        expect(board.getCell(0, 0)!.slice(1)).toEqual(
          original.slice(0, prefixIndex)
        );
        expect(board.getCell(0, 1)!.slice(1)).toEqual(
          original.slice(prefixIndex, at + 1)
        );
        expect(board.getCell(1, 1)![1].toJson()).toEqual(
          original[prefixIndex].toJson()
        );
        expect(board.getCell(1, 1)![1]).not.toBe(original[prefixIndex]);
        expect(board.getCell(1, 1)!.slice(2)).toEqual(original.slice(at + 1));
      }
      const after = structuredClone(model.getState());
      expect(history.undo()).toBe(true);
      expect(model.getState()).toEqual(before);
      expect(history.canUndo()).toBe(false);
      expect(history.redo()).toBe(true);
      expect(model.getState()).toEqual(after);
    }
  );
}

for (const source of ['q+12', 'x=12', 'x=1\\iff y=23']) {
  test(
    'initial native split removes only the explicit selection and retains the active prefix: ' +
      source,
    () => {
      const { model, history } = setup();
      model.root.body = parseLatex(source);
      const original = model.root.body!.slice(1),
        end = original.length - 1;
      model.setSelection(
        model.offsetOf(original[end - 2]),
        model.offsetOf(original[end - 1])
      );
      history.reset();
      history.snapshot();
      const before = structuredClone(model.getState());
      expect(splitAlignedRow(model)).toBe(true);
      const board = model.root.body![1] as ArrayAtom;
      const originalSurvivors = original.filter((_, i) => i !== end - 1);
      const actual = board.rows.flatMap((r) =>
        r.flatMap((c) => c!.filter((a) => a.type !== 'first'))
      );
      expect(actual.filter((a) => original.includes(a))).toEqual(
        originalSurvivors
      );
      const after = structuredClone(model.getState());
      expect(history.undo()).toBe(true);
      expect(model.getState()).toEqual(before);
      expect(history.redo()).toBe(true);
      expect(model.getState()).toEqual(after);
    }
  );
}

test.each([
  'x=12',
  'x\\sim12',
  'P\\land Q',
  'x=1\\iff y=2\\implies z=3',
  'x=\\frac{}{b}',
  'x=1=2=3=4=5=6=7=8=9',
])(
  'raw unadmitted split boundary preserves source, selection and history: %s',
  (source) => {
    const { model, history } = setup();
    model.root.body = parseLatex(source);
    const original = model.root.body!.slice(1);
    model.position = model.offsetOf(original[0]);
    history.reset();
    history.snapshot();
    const before = structuredClone(model.getState());
    expect(splitAlignedRow(model)).toBe(false);
    expect(model.getState()).toEqual(before);
    expect(history.canUndo()).toBe(false);
  }
);

test('single-pair continuation joins an actual nonempty suffix at its row-start sentinel without trapping', () => {
  const { model, history, array } = setup(
    '\\begin{alignedat}{1}x&=1\\\\&2\\end{alignedat}'
  );
  const original = array().rows.flatMap((r) => r.flatMap((c) => c!.slice(1)));
  model.position = model.offsetOf(array().getCell(1, 1)![0]);
  history.reset();
  history.snapshot();
  const before = structuredClone(model.getState());
  expect(backspaceAlignedRow(model)).toBe(true);
  expect(rows(array())).toEqual([['x', '=12']]);
  expect(array().rows.flatMap((r) => r.flatMap((c) => c!.slice(1)))).toEqual(
    original
  );
  expect(model.position).toBe(model.offsetOf(array().getCell(0, 1)![2]));
  const after = structuredClone(model.getState());
  expect(history.undo()).toBe(true);
  expect(model.getState()).toEqual(before);
  expect(history.canUndo()).toBe(false);
  expect(history.redo()).toBe(true);
  expect(model.getState()).toEqual(after);
});

test('single-pair join with empty previous RHS retains the actual RHS join sentinel and coherent native history', () => {
  const { model, history, array } = setup(
    '\\begin{alignedat}{1}x&\\\\&2\\end{alignedat}'
  );
  model.position = model.offsetOf(array().getCell(1, 1)![0]);
  history.reset();
  history.snapshot();
  const before = structuredClone(model.getState());
  expect(backspaceAlignedRow(model)).toBe(true);
  expect(rows(array())).toEqual([['x', '2']]);
  expect(model.position).toBe(model.offsetOf(array().getCell(0, 1)![0]));
  expect(history.undo()).toBe(true);
  expect(model.getState()).toEqual(before);
});

test('single-pair row join preserves veto/read-only and declines multilanes without reordering cells', () => {
  const simple = setup('\\begin{alignedat}{1}x&=1\\\\&2\\end{alignedat}');
  simple.select(1, 1);
  simple.history.reset();
  simple.history.snapshot();
  const before = structuredClone(simple.model.getState());
  simple.model.contentWillChange = jest.fn(() => false);
  expect(backspaceAlignedRow(simple.model)).toBe(false);
  expect(simple.model.getState()).toEqual(before);
  expect(simple.history.canUndo()).toBe(false);
  simple.model.contentWillChange = jest.fn(() => true);
  (simple.model.mathfield as any).isSelectionEditable = false;
  expect(backspaceAlignedRow(simple.model)).toBe(false);
  expect(simple.model.getState()).toEqual(before);
  const multi = setup();
  multi.select(1, 0);
  const exact = structuredClone(multi.model.getState());
  expect(backspaceAlignedRow(multi.model)).toBe(false);
  expect(multi.model.getState()).toEqual(exact);
});

test('Tab restores a chosen axis across consecutive centered blanks without removing or reordering lines', () => {
  const { model, history } = setup();
  model.root.body = parseLatex('x=1');
  model.position = model.offsetOf(model.root.body![3]);
  expect(continueAlignedRow(model)).toBe(true);
  expect(replaceAlignedPrefix(model, '<')).toBe(true);
  expect(centerAlignedContinuation(model)).toBe(true);
  expect(continueAlignedRow(model)).toBe(true);
  expect(continueAlignedRow(model)).toBe(true);
  const board = model.root.body![1] as ArrayAtom;
  expect(board.rowCount).toBe(4);
  const original = (board.getCell(0, 0)![1] as ArrayAtom).rows[0].map((c) =>
    c!.map((a) => a.toJson())
  );
  const before = structuredClone(model.getState());
  expect(canMoveAlignedContinuation(model, 'deeper')).toBe(true);
  expect(model.getState()).toEqual(before);
  expect(moveAlignedContinuation(model, 'deeper')).toBe(true);
  const group = model.root.body![1] as ArrayAtom;
  expect(group.environmentName).toBe('alignedat');
  expect(group.rowCount).toBe(4);
  expect(group.rows[0].map((c) => c!.map((a) => a.toJson()))).toEqual(original);
  for (const row of [1, 2])
    expect(group.rows[row].every((c) => c!.length === 1)).toBe(true);
  expect(group.getCell(3, 1)![1].value).toBe('<');
  expect(model.at(model.position)).toBe(group.getCell(3, 1)![1]);
  const after = structuredClone(model.getState());
  expect(history.undo()).toBe(true);
  expect(model.getState()).toEqual(before);
  expect(history.redo()).toBe(true);
  expect(model.getState()).toEqual(after);
  // Export/reparse has the same meaningful empty rows and authored order.
  const fresh = parseLatex(latex(model.root.body![1]))[0] as ArrayAtom;
  expect(fresh.rowCount).toBe(4);
  expect(fresh.getCell(3, 1)![1].value).toBe('<');
  for (const row of [1, 2])
    expect(fresh.rows[row].every((c) => c!.length === 1)).toBe(true);
});

function blankAxisFixture() {
  const state = setup();
  const { model } = state;
  model.root.body = parseLatex('x=1');
  model.position = model.offsetOf(model.root.body![3]);
  expect(continueAlignedRow(model)).toBe(true);
  expect(replaceAlignedPrefix(model, '<')).toBe(true);
  expect(centerAlignedContinuation(model)).toBe(true);
  expect(continueAlignedRow(model)).toBe(true);
  return { ...state, board: model.root.body![1] as ArrayAtom };
}

test.each(['nonempty', 'annotation', 'gap', 'capacity', 'selection', 'veto'])(
  'centered blank axis restoration retains boundaries and native state: %s',
  (boundary) => {
    const { model, history, board } = blankAxisFixture();
    const group = board.getCell(0, 0)![1] as ArrayAtom;
    if (boundary === 'nonempty') board.setCell(1, 0, parseLatex('y=2'));
    if (boundary === 'annotation')
      board.setCell(1, 0, parseLatex('\\qquad\\text{Keep}'));
    if (boundary === 'gap') board.rowGaps = [{ dimension: 2, unit: 'em' }];
    if (boundary === 'capacity') group.maxRows = 2;
    if (boundary === 'selection')
      model.setSelection(model.position - 1, model.position);
    if (boundary === 'veto') model.contentWillChange = jest.fn(() => false);
    const before = structuredClone(model.getState()),
      undo = history.canUndo(),
      redo = history.canRedo();
    expect(moveAlignedContinuation(model, 'deeper')).toBe(false);
    expect(model.getState()).toEqual(before);
    expect(history.canUndo()).toBe(undo);
    expect(history.canRedo()).toBe(redo);
  }
);

test('a stale centered operator witness cannot override a changed native source anchor', () => {
  const { model, board } = blankAxisFixture();
  const stale = structuredClone(board.generatedContinuation!);
  const group = board.getCell(0, 0)![1] as ArrayAtom;
  group.setCell(0, 1, parseLatex('=9'));
  board.generatedContinuation = stale;
  expect(moveAlignedContinuation(model, 'deeper')).toBe(true);
  const actual = model.root.body![1] as ArrayAtom;
  expect(actual.getCell(0, 1)![2].value).toBe('9');
  expect(actual.getCell(2, 1)![1].value).toBe('=');
});

test('restoring an axis in a middle root section preserves surrounding steps and their spacing', () => {
  const { model, history } = setup(
    '\\begin{gathered}p+1\\\\\\begin{alignedat}{1}x&=1\\end{alignedat}\\\\\\\\\\\\r+2\\end{gathered}'
  );
  const board = model.root.body![1] as ArrayAtom;
  expect(board.rowCount).toBe(5);
  board.rowGaps = [
    { dimension: 1, unit: 'em' },
    { dimension: 0 },
    { dimension: 0 },
    { dimension: 2, unit: 'em' },
  ];
  const first = board.getCell(0, 0)!.slice(1),
    last = board.getCell(4, 0)!.slice(1);
  model.position = model.offsetOf(board.getCell(3, 0)![0]);
  const before = structuredClone(model.getState());
  expect(moveAlignedContinuation(model, 'deeper')).toBe(true);
  expect(board.rowCount).toBe(3);
  expect(board.getCell(0, 0)!.slice(1)).toEqual(first);
  expect(board.getCell(2, 0)!.slice(1)).toEqual(last);
  expect(board.rowGaps).toEqual([
    { dimension: 1, unit: 'em' },
    { dimension: 2, unit: 'em' },
  ]);
  const group = board.getCell(1, 0)![1] as ArrayAtom;
  expect(group.rowCount).toBe(3);
  expect(group.rows[1].every((c) => c!.length === 1)).toBe(true);
  expect(group.getCell(2, 1)![1].value).toBe('=');
  const after = structuredClone(model.getState());
  expect(history.undo()).toBe(true);
  expect(model.getState()).toEqual(before);
  expect(history.redo()).toBe(true);
  expect(model.getState()).toEqual(after);
});

test('removing restored blank rows returns through actual sentinels and never deletes the preceding equation', () => {
  const { model, history } = blankAxisFixture();
  expect(continueAlignedRow(model)).toBe(true);
  expect(moveAlignedContinuation(model, 'deeper')).toBe(true);
  expect(backspaceAlignedRow(model)).toBe(true);
  expect(centerAlignedContinuation(model)).toBe(true);
  const before = structuredClone(model.getState());
  expect(backspaceAlignedRow(model)).toBe(true);
  const group = (model.root.body![1] as ArrayAtom).getCell(
    0,
    0
  )![1] as ArrayAtom;
  expect(group.rowCount).toBe(3);
  expect(model.at(model.position)).toBe(group.getCell(2, 0)![0]);
  expect(backspaceAlignedRow(model)).toBe(true);
  expect(group.rowCount).toBe(2);
  expect(model.at(model.position)).toBe(group.getCell(1, 0)![0]);
  expect(backspaceAlignedRow(model)).toBe(true);
  expect(group.rowCount).toBe(1);
  expect(model.at(model.position)).toBe(group.getCell(0, 1)!.at(-1));
  expect(
    group
      .getCell(0, 1)!
      .slice(1)
      .map((a) => a.toJson())
  ).toEqual([{ type: 'mrel', value: '=' }, '1']);
  const after = structuredClone(model.getState());
  for (let i = 0; i < 3; i++) expect(history.undo()).toBe(true);
  expect(model.getState()).toEqual(before);
  for (let i = 0; i < 3; i++) expect(history.redo()).toBe(true);
  expect(model.getState()).toEqual(after);
});

test.each(['comment', 'unrelated-root', 'veto', 'composition'])(
  'empty declared-row deletion keeps native boundaries and history: %s',
  (boundary) => {
    const { model, history } = setup(
      '\\begin{alignedat}{1}x&=1\\\\&\\end{alignedat}'
    );
    const a = model.root.body![1] as ArrayAtom;
    if (boundary === 'comment') a.setCell(1, 1, parseLatex('\\qquad\\text{}'));
    if (boundary === 'unrelated-root')
      model.root.addChildrenAfter(parseLatex('+2'), a);
    if (boundary === 'veto') model.contentWillChange = jest.fn(() => false);
    if (boundary === 'composition')
      a.setCell(0, 0, [new Atom({ type: 'composition', mode: 'math' })]);
    model.position = model.offsetOf(a.getCell(1, 0)![0]);
    const before = structuredClone(model.getState()),
      undo = history.canUndo(),
      redo = history.canRedo();
    expect(backspaceAlignedRow(model)).toBe(false);
    expect(model.getState()).toEqual(before);
    expect(history.canUndo()).toBe(undo);
    expect(history.canRedo()).toBe(redo);
  }
);

test.each(['<', '>', '\\le', '\\ge', '\\ne'])(
  'native insertion after deleting a generated relation retains the compatible typed prefix: %s',
  (operator) => {
    const { model, history } = setup();
    model.root.body = parseLatex('x=1');
    model.position = model.offsetOf(model.root.body![3]);
    expect(continueAlignedRow(model)).toBe(true);
    expect(backspaceAlignedRow(model)).toBe(true);
    const array = model.root.body![1] as ArrayAtom;
    const input = parseLatex(operator)[0];
    input.applyStyle({ fontSeries: 'b' });
    array.addChildrenAfter([input], model.at(model.position));
    model.position = model.offsetOf(input);
    history.snapshot();
    const before = structuredClone(model.getState());
    expect(array.continuationOrigin!.prefix).toEqual(input.toJson());
    expect(canCenterAlignedContinuation(model)).toBe(true);
    expect(centerAlignedContinuation(model)).toBe(true);
    expect(moveAlignedContinuation(model, 'deeper')).toBe(true);
    const actual = model.root.body![1] as ArrayAtom;
    expect(actual.getCell(1, 1)![1].toJson()).toEqual(input.toJson());
    const after = structuredClone(model.getState());
    expect(history.undo()).toBe(true);
    expect(history.undo()).toBe(true);
    expect(model.getState()).toEqual(before);
    expect(history.redo()).toBe(true);
    expect(history.redo()).toBe(true);
    expect(model.getState()).toEqual(after);
  }
);

test.each(['\\iff', '\\implies', 'a', 'unknown-style-source'])(
  'native input does not adopt incompatible or stale generated relation provenance: %s',
  (kind) => {
    const { model } = setup();
    model.root.body = parseLatex('x=1');
    model.position = model.offsetOf(model.root.body![3]);
    expect(continueAlignedRow(model)).toBe(true);
    expect(backspaceAlignedRow(model)).toBe(true);
    const array = model.root.body![1] as ArrayAtom;
    if (kind === 'unknown-style-source') {
      const stale = structuredClone(array.generatedContinuation!);
      array.setCell(0, 1, parseLatex('=9'));
      array.generatedContinuation = stale;
    }
    const input = parseLatex(kind === 'unknown-style-source' ? '<' : kind)[0];
    array.addChildrenAfter([input], model.at(model.position));
    model.position = model.offsetOf(input);
    const before = structuredClone(model.getState());
    expect(canCenterAlignedContinuation(model)).toBe(false);
    expect(centerAlignedContinuation(model)).toBe(false);
    expect(model.getState()).toEqual(before);
  }
);

function committedTypedPrefix() {
  const state = setup();
  const { model, history } = state;
  model.root.body = parseLatex('x=1');
  model.position = model.offsetOf(model.root.body![3]);
  expect(continueAlignedRow(model)).toBe(true);
  expect(backspaceAlignedRow(model)).toBe(true);
  const array = model.root.body![1] as ArrayAtom;
  for (const input of ['<', 'a']) {
    const atoms = parseLatex(input);
    array.addChildrenAfter(atoms, model.at(model.position));
    model.position = model.offsetOf(atoms.at(-1)!);
    history.snapshot();
  }
  expect(continueAlignedRow(model)).toBe(true);
  return { ...state, group: model.root.body![1] as ArrayAtom };
}

test('native row provenance survives a later continuation, history and return to the prior operand', () => {
  const { model, history, group } = committedTypedPrefix();
  expect(group.rowContinuationOrigin(1, 1)!.prefix.value).toBe('<');
  const before = structuredClone(model.getState());
  const restored = fromJson(group.toJson()) as ArrayAtom;
  expect(restored.rowContinuationOrigin(1, 1)).toEqual(
    group.rowContinuationOrigin(1, 1)
  );
  const fresh = parseLatex(latex(group))[0] as ArrayAtom;
  expect(fresh.rowContinuationOrigin(1, 1)).toBeUndefined();
  expect(backspaceAlignedRow(model)).toBe(true);
  expect(centerAlignedContinuation(model)).toBe(true);
  expect(backspaceAlignedRow(model)).toBe(true);
  const a = model.at(model.position);
  expect(a.value).toBe('a');
  model.position = model.offsetOf(a.leftSibling);
  a.parent!.removeChild(a);
  history.snapshot();
  expect(canCenterAlignedContinuation(model)).toBe(true);
  expect(centerAlignedContinuation(model)).toBe(true);
  expect(moveAlignedContinuation(model, 'deeper')).toBe(true);
  expect((model.root.body![1] as ArrayAtom).getCell(1, 1)![1].value).toBe('<');
  const after = structuredClone(model.getState());
  // Every recorded native action retains the archived frame in its own state.
  for (let i = 0; i < 6; i++) expect(history.undo()).toBe(true);
  expect(model.getState()).toEqual(before);
  for (let i = 0; i < 6; i++) expect(history.redo()).toBe(true);
  expect(model.getState()).toEqual(after);
});

test.each([
  'bad-row',
  'bad-prefix',
  'excess-records',
  'stale-source',
  'oversized-witness',
  'clear-for-paste',
])(
  'stored continuation history cannot manufacture body content or adopt stale scope: %s',
  (fault) => {
    const { group } = committedTypedPrefix();
    const json: any = structuredClone(group.toJson()),
      originalSource = latex(group);
    const stored = json.continuationOrigins[0];
    if (fault === 'bad-row') stored.row = '1';
    if (fault === 'bad-prefix')
      stored.prefix = { type: 'mrel', value: 'arbitrary text' };
    if (fault === 'excess-records') {
      json.continuationOrigins = Array.from(
        { length: group.rowCount + 1 },
        () => stored
      );
    }
    if (fault === 'oversized-witness') stored.returnCell = 'x'.repeat(200001);
    if (fault === 'stale-source')
      stored.returnCell = 'SOURCE THAT MUST NOT REPLACE MATH';
    const restored = fromJson(json) as ArrayAtom;
    expect(latex(restored)).toBe(originalSource);
    if (fault === 'clear-for-paste') {
      restored.generatedContinuation = undefined;
      expect(restored.rowContinuationOrigin(1, 1)).toBeUndefined();
    } else if (fault !== 'stale-source')
      expect(restored.rowContinuationOrigin(1, 1)).toBeUndefined();
    else {
      const { model } = setup();
      model.root.body = [restored];
      restored.removeRow(2);
      const a = restored.getCell(1, 1)!.at(-1)!;
      a.parent!.removeChild(a);
      model.position = model.offsetOf(restored.getCell(1, 1)![1]);
      const before = structuredClone(model.getState());
      expect(centerAlignedContinuation(model)).toBe(false);
      expect(model.getState()).toEqual(before);
    }
  }
);

test('stored native row frames rebase around unrelated rows and drop crossed return anchors', () => {
  const { group } = committedTypedPrefix();
  const original = structuredClone(group.rowContinuationOrigin(1, 1)!);
  group.addRowBefore(0);
  expect(group.rowContinuationOrigin(2, 1)).toEqual({ ...original, row: 2 });
  group.removeRow(0);
  expect(group.rowContinuationOrigin(1, 1)).toEqual(original);
  group.addRowBefore(1);
  expect(group.rowContinuationOrigin(2, 1)).toBeUndefined();
  expect(
    group
      .getCell(2, 1)!
      .slice(1)
      .map((a) => a.value)
  ).toEqual(['<', 'a']);
});

test('ordinary native mutation drops stale row witnesses before a history snapshot', () => {
  const { group } = committedTypedPrefix();
  const old = group.getCell(0, 1)!.at(-1)!;
  group.removeChild(old);
  group.addChildrenAfter(parseLatex('9'), group.getCell(0, 1)!.at(-1)!);
  expect(group.rowContinuationOrigin(1, 1)).toBeUndefined();
  const json = structuredClone(group.toJson());
  expect((fromJson(json) as ArrayAtom).toJson()).toEqual(json);
  expect(latex(group)).toContain('=9');
});

function earlierErasedRow(nested = false, annotated = false) {
  const { model, history } = setup();
  model.mathfield.options = {
    defaultMode: 'math',
    experimentalRowContinuation: true,
  } as any;
  model.root.body = parseLatex(
    'x=1' + (annotated ? '\\qquad\\text{Keep}' : '')
  );
  model.position = model.offsetOf(model.root.body![3]);
  history.reset();
  history.snapshot();
  expect(continueAlignedRow(model)).toBe(true);
  const group = model.root.body![1] as ArrayAtom;
  const write = (text: string) => {
    const atoms = parseLatex(text);
    group.addChildrenAfter(atoms, model.at(model.position));
    model.position = model.offsetOf(atoms[atoms.length - 1]);
    history.snapshot();
    return atoms;
  };
  const [a] = write('a');
  expect(continueAlignedRow(model)).toBe(true);
  const [b] = write('b');
  const operator = a.leftSibling;
  group.removeChild(a);
  model.position = model.offsetOf(operator);
  history.snapshot();

  if (nested) {
    const board = parseLatex(
      '\\begin{gathered}q+1\\\\0\\\\r+2\\end{gathered}'
    )[0] as ArrayAtom;
    model.root.removeBranch('body');
    board.setCell(1, 0, [group]);
    model.root.body = [board];
    model.position = model.offsetOf(operator);
    history.reset();
    history.snapshot();
  }
  return { model, history, group, b };
}

test('centering an earlier erased generated row preserves later authored rows and exact native history', () => {
  const { model, history, group, b } = earlierErasedRow();
  const before = structuredClone(model.getState()),
    original = group.getCell(0, 0)![1];
  expect(canCenterAlignedContinuation(model)).toBe(true);
  expect(centerAlignedContinuation(model)).toBe(true);
  const board = model.root.body![1] as ArrayAtom;
  expect(board.environmentName).toBe('gathered');
  expect(board.rowCount).toBe(3);
  expect(board.getCell(1, 0)!.length).toBe(1);
  const left = board.getCell(0, 0)![1] as ArrayAtom,
    right = board.getCell(2, 0)![1] as ArrayAtom;
  expect(left.getCell(0, 0)![1]).toBe(original);
  expect(right.getCell(0, 1)![2]).toBe(b);
  expect(latex(left)).toContain('x & =1');
  expect(latex(right)).toContain('& =b');
  expect(model.at(model.position)).toBe(board.getCell(1, 0)![0]);
  const centered = structuredClone(model.getState());
  expect(history.undo()).toBe(true);
  expect(model.getState()).toEqual(before);
  expect(history.redo()).toBe(true);
  expect(model.getState()).toEqual(centered);
});

test('nonterminal centering preserves nested neighbors, native style and explicit adjacent gaps', () => {
  const { model, history, group, b } = earlierErasedRow(true);
  const board = model.root.body![1] as ArrayAtom;
  board.rowGaps = [
    { dimension: 11, unit: 'pt' },
    { dimension: 13, unit: 'pt' },
  ];
  group.rowGaps = [
    { dimension: 2, unit: 'pt' },
    { dimension: 3, unit: 'pt' },
  ];
  group.style = { color: '#c00' };
  group.arraystretch = 1.5;
  group.classes = ['native-test'];
  group.isDirty = true;
  const first = board.getCell(0, 0)!.slice(1),
    last = board.getCell(2, 0)!.slice(1),
    before = structuredClone(model.getState());
  expect(centerAlignedContinuation(model)).toBe(true);
  expect(board.rowCount).toBe(5);
  expect(board.getCell(0, 0)!.slice(1)).toEqual(first);
  expect(board.getCell(4, 0)!.slice(1)).toEqual(last);
  expect(board.rowGaps).toEqual([
    { dimension: 11, unit: 'pt' },
    { dimension: 2, unit: 'pt' },
    { dimension: 3, unit: 'pt' },
    { dimension: 13, unit: 'pt' },
  ]);
  const suffix = board.getCell(3, 0)![1] as ArrayAtom;
  expect(suffix.getCell(0, 1)![2]).toBe(b);
  expect(suffix.style).toEqual(group.style);
  expect(suffix.arraystretch).toBe(1.5);
  expect(suffix.classes).toEqual(['native-test']);
  const centered = structuredClone(model.getState());
  expect(history.undo()).toBe(true);
  expect(model.getState()).toEqual(before);
  expect(history.redo()).toBe(true);
  expect(model.getState()).toEqual(centered);
});

test.each([
  'readonly',
  'veto',
  'stale',
  'snapshot',
  'root-capacity',
  'delimiter',
  'minimum',
  'changed-source',
])(
  'nonterminal centering rejects without losing native content/history: %s',
  (kind) => {
    const { model, history } = earlierErasedRow(true);
    history.snapshot();
    model.position = 0;
    history.snapshot();
    expect(history.undo()).toBe(true);
    const board = model.root.body![1] as ArrayAtom,
      group = board.getCell(1, 0)![1] as ArrayAtom;
    if (kind === 'root-capacity') board.maxRows = 4;
    if (kind === 'delimiter') group.leftDelim = '[';
    if (kind === 'minimum') group.minRows = 2;
    if (kind === 'changed-source') {
      group.removeChild(group.getCell(0, 1)![2]);
      group.addChildrenAfter(parseLatex('9'), group.getCell(0, 1)![1]);
    }
    const before = structuredClone(model.getState()),
      undo = history.canUndo(),
      redo = history.canRedo();
    let hostState: typeof before | undefined;
    if (kind === 'readonly')
      (model.mathfield as any).isSelectionEditable = false;
    if (kind === 'veto') model.contentWillChange = jest.fn(() => false);
    if (kind === 'stale') {
      model.contentWillChange = jest.fn(() => {
        model.position = 0;
        hostState = structuredClone(model.getState());
        return true;
      });
    }
    if (kind === 'snapshot') {
      (model.mathfield as any).snapshot = () => {
        throw Error('NONTERMINAL_SNAPSHOT');
      };
    }
    if (kind === 'snapshot') {
      expect(() => centerAlignedContinuation(model)).toThrow(
        'NONTERMINAL_SNAPSHOT'
      );
    } else expect(centerAlignedContinuation(model)).toBe(false);
    expect(model.getState()).toEqual(hostState ?? before);
    expect(history.canUndo()).toBe(undo);
    expect(history.canRedo()).toBe(redo);
    expect(redo).toBe(true);
  }
);

test('restoring an earlier centered axis preserves the separate following scope and root neighbors', () => {
  const { model, group, b } = earlierErasedRow(true);
  expect(centerAlignedContinuation(model)).toBe(true);
  const board = model.root.body![1] as ArrayAtom,
    suffix = board.getCell(3, 0)![1],
    last = board.getCell(4, 0)!.slice(1);
  expect(moveAlignedContinuation(model, 'deeper')).toBe(true);
  expect(board.rowCount).toBe(4);
  expect(board.getCell(1, 0)![1]).toBe(group);
  expect(board.getCell(2, 0)![1]).toBe(suffix);
  expect(board.getCell(3, 0)!.slice(1)).toEqual(last);
  expect((suffix as ArrayAtom).getCell(0, 1)![2]).toBe(b);
  expect(model.at(model.position).value).toBe('=');
});

test('native ArrayAtom JSON/history preserves its own non-default style without rewriting children', () => {
  const { array } = setup();
  const a = array(),
    before = a.rows.map((row) =>
      row.map((cell) => cell!.map((child) => child.toJson()))
    );
  a.style = { color: '#c00', variant: 'double-struck' };
  a.isDirty = true;
  const restored = fromJson(a.toJson()) as ArrayAtom;
  expect(restored.style).toEqual(a.style);
  expect(
    restored.rows.map((row) =>
      row.map((cell) => cell!.map((child) => child.toJson()))
    )
  ).toEqual(before);
  const lost = structuredClone(a.toJson());
  delete lost.style;
  expect((fromJson(lost) as ArrayAtom).style).not.toEqual(a.style);
});

test('nonterminal split rebases unaffected later continuation memory and discards only crossed return anchors', () => {
  const { model, history, group } = earlierErasedRow();
  model.position = model.offsetOf(group.getCell(2, 1)!.at(-1)!);
  for (const text of ['c', 'd']) {
    expect(continueAlignedRow(model)).toBe(true);
    const atoms = parseLatex(text);
    group.addChildrenAfter(atoms, model.at(model.position));
    model.position = model.offsetOf(atoms[0]);
    history.snapshot();
  }
  expect(group.rowContinuationOrigin(3, 1)).toBeDefined();
  model.position = model.offsetOf(group.getCell(1, 1)![1]);
  expect(centerAlignedContinuation(model)).toBe(true);
  const board = model.root.body![1] as ArrayAtom,
    suffix = board.getCell(2, 0)![1] as ArrayAtom;
  expect(suffix.rowCount).toBe(3);
  expect(suffix.rowContinuationOrigin(0, 1)).toBeUndefined();
  expect(suffix.rowContinuationOrigin(1, 1)).toMatchObject({
    row: 1,
    col: 1,
    returnCell: '=b',
  });
  expect(suffix.continuationOrigin).toMatchObject({
    row: 2,
    col: 1,
    returnCell: '=c',
  });
  const c = suffix.getCell(1, 1)![2];
  suffix.removeChild(c);
  model.position = model.offsetOf(suffix.getCell(1, 1)![1]);
  history.snapshot();
  expect(centerAlignedContinuation(model)).toBe(true);
  expect(board.rowCount).toBe(5);
  expect(latex(board)).toContain('=b');
  expect(latex(board)).toContain('=d');
});

test('removing an earlier generated prefix archives an unrelated later local return frame', () => {
  const { model, history, group } = earlierErasedRow();
  model.position = model.offsetOf(group.getCell(2, 1)!.at(-1)!);
  for (const text of ['c', 'd']) {
    expect(continueAlignedRow(model)).toBe(true);
    const atoms = parseLatex(text);
    group.addChildrenAfter(atoms, model.at(model.position));
    model.position = model.offsetOf(atoms[0]);
    history.snapshot();
  }
  model.position = model.offsetOf(group.getCell(1, 1)![1]);
  expect(backspaceAlignedRow(model)).toBe(true);
  expect(group.rowContinuationOrigin(4, 1)).toMatchObject({
    row: 4,
    col: 1,
    returnCell: '=c',
  });
  expect(centerAlignedContinuation(model)).toBe(true);
  const suffix = (model.root.body![1] as ArrayAtom).getCell(
    2,
    0
  )![1] as ArrayAtom;
  expect(suffix.rowContinuationOrigin(2, 1)).toMatchObject({
    row: 2,
    col: 1,
    returnCell: '=c',
  });
  const d = suffix.getCell(2, 1)![2];
  suffix.removeChild(d);
  model.position = model.offsetOf(suffix.getCell(2, 1)![1]);
  expect(canCenterAlignedContinuation(model)).toBe(true);
});

test('moving rows preserves their known empty comment column through source and native navigation', () => {
  const { model } = earlierErasedRow(false, true);
  expect(centerAlignedContinuation(model)).toBe(true);
  const suffix = (model.root.body![1] as ArrayAtom).getCell(
    2,
    0
  )![1] as ArrayAtom;
  expect(suffix.colCount).toBe(4);
  expect(suffix.getCell(0, 3)!.at(-1)!.toJson()).toMatchObject({
    type: 'text',
    mode: 'text',
    value: '',
  });
  const fresh = parseLatex(latex(suffix))[0] as ArrayAtom;
  expect(fresh.getCell(0, 3)!.at(-1)!.toJson()).toMatchObject({
    type: 'text',
    mode: 'text',
    value: '',
  });
  model.position = model.offsetOf(suffix.getCell(0, 1)!.at(-1)!);
  expect(enterRowComment(model)).toBe(true);
  expect(suffix.colCount).toBe(4);
  expect(model.mode).toBe('text');
});

test('centering remembers every declared axis choice, including a changed later relation', () => {
  const { model, history, array } = setup(
    '\\begin{alignedat}{2}a&\\iff b&c&=d\\\\e&\\iff f&g&=h\\end{alignedat}'
  );
  model.position = model.offsetOf(array().getCell(0, 3)!.at(-1)!);
  expect(continueAlignedRow(model)).toBe(true);
  expect(replaceAlignedPrefix(model, '<')).toBe(true);
  expect(centerAlignedContinuation(model)).toBe(true);
  expect(
    (
      model.root.body![1] as ArrayAtom
    ).generatedContinuation?.rootLanePrefixes?.at(-1)?.prefix.value
  ).toBe('<');
  const centered = structuredClone(model.getState());
  expect(history.undo()).toBe(true);
  expect(history.redo()).toBe(true);
  expect(model.getState()).toEqual(centered);
  expect(
    (
      model.root.body![1] as ArrayAtom
    ).generatedContinuation?.rootLanePrefixes?.at(-1)?.prefix.value
  ).toBe('<');
  expect(moveAlignedContinuation(model, 'deeper')).toBe(true);
  expect(moveAlignedContinuation(model, 'deeper')).toBe(true);
  expect(model.at(model.position).value).toBe('<');
});

test.each([
  'column',
  'family',
  'duplicate',
  'count',
  'size',
  'source',
  'target',
])(
  'root axis-choice history rejects malformed or stale scoped metadata: %s',
  (fault) => {
    const { model, array } = setup(
      '\\begin{alignedat}{2}a&\\iff b&c&=d\\\\e&\\iff f&g&=h\\end{alignedat}'
    );
    model.position = model.offsetOf(array().getCell(0, 3)!.at(-1)!);
    expect(continueAlignedRow(model)).toBe(true);
    expect(replaceAlignedPrefix(model, '<')).toBe(true);
    expect(centerAlignedContinuation(model)).toBe(true);
    const board = model.root.body![1] as ArrayAtom,
      source = latex(board),
      json: any = structuredClone(board.toJson()),
      pending = json.generatedContinuation;
    expect(pending.rootLanePrefixes[1].prefix.value).toBe('<');
    if (fault === 'column') pending.rootLanePrefixes[1].col = 7;
    if (fault === 'family')
      pending.rootLanePrefixes[1].prefix = parseLatex('\\implies')[0].toJson();
    if (fault === 'duplicate') {
      pending.rootLanePrefixes.push(
        structuredClone(pending.rootLanePrefixes[0])
      );
    }
    if (fault === 'count') {
      pending.rootLanePrefixes = Array.from({ length: 5 }, () =>
        structuredClone(pending.rootLanePrefixes[0])
      );
    }
    if (fault === 'size') {
      pending.rootLanePrefixes[1].prefix.style = {
        fontFamily: 'X'.repeat(200001),
      };
    }
    if (fault === 'source') pending.returnCell += 'stale';
    if (fault === 'target') pending.returnTarget.row = 99999;
    const restored = fromJson(json) as ArrayAtom;
    expect(restored.generatedContinuation).toBeUndefined();
    expect(latex(restored)).toBe(source);
    expect(latex(restored)).not.toContain('<');
  }
);

test('declared logical axes traverse in authored order before the final expression relation', () => {
  const { model, history, array } = setup(
    '\\begin{alignedat}{3}a&\\iff b&&\\implies c&&=d\\end{alignedat}'
  );
  model.position = model.offsetOf(array().getCell(0, 1)!.at(-1)!);
  expect(continueAlignedRow(model)).toBe(true);
  const before = structuredClone(model.getState());
  expect(moveAlignedContinuation(model, 'deeper')).toBe(true);
  expect(model.parentCell).toEqual([1, 3]);
  expect(model.at(model.position).command).toBe('\\implies');
  expect(moveAlignedContinuation(model, 'deeper')).toBe(true);
  expect(model.parentCell).toEqual([1, 5]);
  expect(model.at(model.position).value).toBe('=');
  const after = structuredClone(model.getState());
  expect(history.undo()).toBe(true);
  expect(history.undo()).toBe(true);
  expect(model.getState()).toEqual(before);
  expect(history.redo()).toBe(true);
  expect(history.redo()).toBe(true);
  expect(model.getState()).toEqual(after);
});

test('continuing an earlier logical block never overwrites the next declared logical axis with its equality', () => {
  const { model, array } = setup(
    '\\begin{alignedat}{3}a&\\iff b&&\\implies c&&=d\\end{alignedat}'
  );
  model.position = model.offsetOf(array().getCell(0, 1)!.at(-1)!);
  expect(continueAlignedRow(model)).toBe(true);
  const a = array(),
    logical = a.getCell(1, 1)![1],
    operand = parseLatex('p=q');
  a.setCell(1, 1, [logical, ...operand]);
  model.position = model.offsetOf(operand.at(-1)!);
  expect(continueAlignedRow(model)).toBe(true);
  expect(a.getCell(1, 1)!.slice(1)).toEqual([logical, ...operand]);
  expect(a.getCell(1, 3)).toHaveLength(1);
  expect(model.parentCell).toEqual([2, 1]);
});

test('only the final declared expression axis refines a completed last logical operand', () => {
  const { model, array } = setup(
    '\\begin{alignedat}{3}a&\\iff b&&\\implies c&&=d\\end{alignedat}'
  );
  model.position = model.offsetOf(array().getCell(0, 3)!.at(-1)!);
  expect(continueAlignedRow(model)).toBe(true);
  const a = array(),
    logical = a.getCell(1, 3)![1],
    operand = parseLatex('p=q');
  a.setCell(1, 3, [logical, ...operand]);
  model.position = model.offsetOf(operand.at(-1)!);
  expect(continueAlignedRow(model)).toBe(true);
  expect(a.getCell(1, 3)!.slice(1)).toEqual([logical, operand[0]]);
  expect(a.getCell(1, 5)!.slice(1)).toEqual(operand.slice(1));
  expect(model.parentCell).toEqual([2, 3]);
});

test.each([
  'null',
  'sparse',
  'sparse-final',
  'unsupported-order',
  'excess-column',
])(
  'ordered native lane history rejects malformed data without exceptions or source loss: %s',
  (fault) => {
    const { model, array } = setup(
      '\\begin{alignedat}{3}a&\\iff b&&\\implies c&&=d\\end{alignedat}'
    );
    model.position = model.offsetOf(array().getCell(0, 1)!.at(-1)!);
    expect(continueAlignedRow(model)).toBe(true);
    const source = latex(array()),
      json: any = structuredClone(array().toJson());
    if (fault === 'null') json.generatedContinuation.lanePrefixes[0] = null;
    if (fault === 'sparse') delete json.generatedContinuation.lanePrefixes[0];
    if (fault === 'sparse-final')
      delete json.generatedContinuation.lanePrefixes[2];

    if (fault === 'unsupported-order') {
      json.generatedContinuation.lanePrefixes[0].prefix =
        parseLatex('=')[0].toJson();
    }
    if (fault === 'excess-column') {
      json.generatedContinuation.lanePrefixes.push({
        col: 7,
        prefix: parseLatex('=')[0].toJson(),
      });
    }
    const restored = fromJson(json) as ArrayAtom;
    expect(restored.generatedContinuation).toBeUndefined();
    expect(latex(restored)).toBe(source);
  }
);

test.each([false, true])(
  'natural multiple logical connectors materialize only the next requested native axis; annotation %s',
  (annotation) => {
    const { model, history } = setup();
    model.root.body = parseLatex(
      'x=1\\iff y=2\\implies z=3\\iff t<4' +
        (annotation ? '\\qquad\\text{Original}' : '')
    );
    const original = model.root.body!.filter((a) => a.type !== 'first'),
      originalJson = original.map((a) => a.toJson());
    model.position = model.offsetOf(
      annotation ? original.find((a) => a.value === '4')! : original.at(-1)!
    );
    history.reset();
    history.snapshot();
    const before = structuredClone(model.getState());
    expect(continueAlignedRow(model)).toBe(true);
    let a = model.root.body![1] as ArrayAtom;
    expect(a.colCount).toBe(annotation ? 4 : 2);
    expect(model.parentCell).toEqual([1, 1]);
    const flattened = () =>
      a.rows[0]
        .flatMap((c) => c!.filter((a) => a.type !== 'first'))
        .map((a) => a.toJson());
    expect(flattened()).toEqual(originalJson);
    for (const [col, command, count] of [
      [3, '\\implies', annotation ? 6 : 4],
      [5, '\\iff', annotation ? 8 : 6],
      [7, '<', 8],
    ] as const) {
      const prior = structuredClone(model.getState());
      expect(moveAlignedContinuation(model, 'deeper')).toBe(true);
      expect(model.parentCell).toEqual([1, col]);
      expect(a.colCount).toBe(count);
      expect(a.getCell(1, col)![1].command || a.getCell(1, col)![1].value).toBe(
        command
      );
      expect(flattened()).toEqual(originalJson);
      const after = structuredClone(model.getState());
      expect(history.undo()).toBe(true);
      expect(model.getState()).toEqual(prior);
      expect(history.redo()).toBe(true);
      expect(model.getState()).toEqual(after);
      // Undo/redo rebuilds native instances; subsequent traversal must use the live array.
      a = model.root.body![1] as ArrayAtom;
    }
    while (history.canUndo()) expect(history.undo()).toBe(true);
    expect(model.getState()).toEqual(before);
  }
);

test('virtual deeper role is not stored before explicit physical descent after root ascent', () => {
  const { model, history } = setup();
  model.root.body = parseLatex('x=1\\iff y=2\\implies z=3');
  model.position = model.offsetOf(model.root.body!.at(-1)!);
  history.reset();
  history.snapshot();
  expect(continueAlignedRow(model)).toBe(true);
  expect(moveAlignedContinuation(model, 'parent')).toBe(true);
  expect(moveAlignedContinuation(model, 'deeper')).toBe(true);
  const a = model.root.body![1] as ArrayAtom;
  expect(a.colCount).toBe(2);
  expect(a.generatedContinuation?.lanePrefixes).toHaveLength(1);
  const restored = fromJson(a.toJson()) as ArrayAtom;
  expect(restored.generatedContinuation).toEqual(a.generatedContinuation);
  expect(moveAlignedContinuation(model, 'deeper')).toBe(true);
  expect(model.parentCell).toEqual([1, 3]);
});
test.each(['veto', 'stale', 'snapshot'])(
  'lazy logical descent %s preserves source, selection and redo transaction',
  (fault) => {
    const { model, history } = setup();
    model.root.body = parseLatex('x=1\\iff y=2\\implies z=3');
    model.position = model.offsetOf(model.root.body!.at(-1)!);
    history.reset();
    history.snapshot();
    expect(continueAlignedRow(model)).toBe(true);
    const before = structuredClone(model.getState());
    if (fault === 'veto') {
      model.contentWillChange = jest.fn(() => false);
      expect(moveAlignedContinuation(model, 'deeper')).toBe(false);
    } else if (fault === 'stale') {
      model.contentWillChange = jest.fn(() => {
        model.position--;
        return true;
      });
      expect(moveAlignedContinuation(model, 'deeper')).toBe(false);
      expect((model.root.body![1] as ArrayAtom).colCount).toBe(2);
      return;
    } else {
      jest.spyOn(model.mathfield, 'snapshot').mockImplementationOnce(() => {
        throw Error('EXPECTED_LAZY_SNAPSHOT');
      });
      expect(() => moveAlignedContinuation(model, 'deeper')).toThrow(
        'EXPECTED_LAZY_SNAPSHOT'
      );
    }
    expect(model.getState()).toEqual(before);
    expect(history.canRedo()).toBe(false);
  }
);

test('raw logical inference rejects an altered later macro body without changing the native tree', () => {
  const { model, history } = setup();
  model.root.body = parseLatex('x=1\\iff y=2\\iff z=3');
  const arrows = model.root.body!.filter((a) => a.command === '\\iff');
  arrows[1].body = parseLatex('Q');
  model.position = model.offsetOf(model.root.body!.at(-1)!);
  history.reset();
  history.snapshot();
  const before = structuredClone(model.getState());
  expect(continueAlignedRow(model)).toBe(false);
  expect(model.getState()).toEqual(before);
  expect(history.canUndo()).toBe(false);
});
test('natural repeated two-connector equality chain is now supported without reordering or eager cells', () => {
  const { model, history } = setup();
  model.root.body = parseLatex('x=1\\iff y=2\\iff z=3');
  const atoms = model.root.body!.slice(1);
  model.position = model.offsetOf(atoms.at(-1)!);
  history.reset();
  history.snapshot();
  expect(continueAlignedRow(model)).toBe(true);
  const a = model.root.body![1] as ArrayAtom;
  expect(a.colCount).toBe(2);
  expect(a.rows[0].flatMap((c) => c!.slice(1))).toEqual(atoms);
  expect(moveAlignedContinuation(model, 'deeper')).toBe(true);
  expect(a.getCell(0, 3)![1].command).toBe('\\iff');
  expect(moveAlignedContinuation(model, 'deeper')).toBe(true);
  expect(a.getCell(0, 5)![1].value).toBe('=');
  expect(a.colCount).toBe(6);
});

test('removing a centered row comment preserves chosen mathematical axes for later restoration', () => {
  const { model, array } = setup(
    '\\begin{alignedat}{2}a&\\iff b&c&=d\\end{alignedat}'
  );
  model.position = model.offsetOf(array().getCell(0, 3)!.at(-1)!);
  expect(continueAlignedRow(model)).toBe(true);
  expect(replaceAlignedPrefix(model, '<')).toBe(true);
  expect(centerAlignedContinuation(model)).toBe(true);
  expect(setRowComment(model, 'Note')).toBe(true);
  expect(setRowComment(model, '')).toBe(true);
  expect(model.mode).toBe('math');
  expect(moveAlignedContinuation(model, 'deeper')).toBe(true);
  expect(moveAlignedContinuation(model, 'deeper')).toBe(true);
  expect(model.at(model.position).value).toBe('<');
});

test.each(['math', 'board-style', 'earlier-style', 'rows', 'root'])(
  'annotation memory capture refuses intervening native %s change',
  (fault) => {
    const { model, array, history } = setup(
      '\\begin{alignedat}{2}a&\\iff b&c&=d\\end{alignedat}'
    );
    model.position = model.offsetOf(array().getCell(0, 3)!.at(-1)!);
    expect(continueAlignedRow(model)).toBe(true);
    expect(replaceAlignedPrefix(model, '<')).toBe(true);
    expect(centerAlignedContinuation(model)).toBe(true);
    const board = model.root.body![1] as ArrayAtom,
      restore = preserveEmptyRootCommentContinuation(model);
    expect(restore).toBeDefined();
    if (fault === 'math') board.setCell(1, 0, parseLatex('u=2'));
    else if (fault === 'board-style') {
      board.style = { color: 'red' };
      board.isDirty = true;
    } else if (fault === 'earlier-style') {
      const group = board.getCell(0, 0)![1] as ArrayAtom;
      group.style = { color: 'red' };
      group.isDirty = true;
    } else if (fault === 'rows') board.addRowAfter(1);
    else expect(history.undo()).toBe(true);
    const before = structuredClone(model.getState());
    restore!();
    expect(model.getState()).toEqual(before);
  }
);

test('removing an empty centered annotation selects the live replacement sentinel rather than its detached predecessor', () => {
  const { model, array } = setup(
    '\\begin{alignedat}{2}a&\\iff b&c&=d\\end{alignedat}'
  );
  model.position = model.offsetOf(array().getCell(0, 3)!.at(-1)!);
  expect(continueAlignedRow(model)).toBe(true);
  expect(replaceAlignedPrefix(model, '<')).toBe(true);
  expect(centerAlignedContinuation(model)).toBe(true);
  expect(enterRowComment(model)).toBe(true);
  expect(removeEmptyRowComment(model)).toBe(true);
  const board = model.root.body![1] as ArrayAtom;
  expect(model.parentCell).toEqual([1, 0]);
  expect(model.position).toBe(model.offsetOf(board.getCell(1, 0)![0]));
  expect(moveAlignedContinuation(model, 'deeper')).toBe(true);
  expect(moveAlignedContinuation(model, 'deeper')).toBe(true);
  expect(model.at(model.position).value).toBe('<');
});

test.each(['veto', 'snapshot'])(
  'centered comment %s does not partially commit its retained axis memory',
  (fault) => {
    const { model, array, history } = setup(
      '\\begin{alignedat}{2}a&\\iff b&c&=d\\end{alignedat}'
    );
    model.position = model.offsetOf(array().getCell(0, 3)!.at(-1)!);
    expect(continueAlignedRow(model)).toBe(true);
    expect(replaceAlignedPrefix(model, '<')).toBe(true);
    expect(centerAlignedContinuation(model)).toBe(true);
    const before = structuredClone(model.getState());
    if (fault === 'veto') {
      model.contentWillChange = jest.fn(() => false);
      expect(setRowComment(model, 'Note')).toBe(false);
    } else {
      jest.spyOn(model.mathfield, 'snapshot').mockImplementationOnce(() => {
        throw Error('EXPECTED_COMMENT_SNAPSHOT');
      });
      expect(() => setRowComment(model, 'Note')).toThrow(
        'EXPECTED_COMMENT_SNAPSHOT'
      );
    }
    expect(model.getState()).toEqual(before);
    expect(history.canRedo()).toBe(false);
  }
);

test('erasing written centered math recovers the prior chosen axes instead of the original relation', () => {
  const { model, array } = setup(
    '\\begin{alignedat}{2}a&\\iff b&c&=d\\end{alignedat}'
  );
  model.position = model.offsetOf(array().getCell(0, 3)!.at(-1)!);
  expect(continueAlignedRow(model)).toBe(true);
  expect(replaceAlignedPrefix(model, '<')).toBe(true);
  expect(centerAlignedContinuation(model)).toBe(true);
  const board = model.root.body![1] as ArrayAtom;
  board.setCell(1, 0, parseLatex('y=2'));
  board.setCell(1, 0, []);
  model.position = model.offsetOf(board.getCell(1, 0)![0]);
  expect(moveAlignedContinuation(model, 'deeper')).toBe(true);
  expect(moveAlignedContinuation(model, 'deeper')).toBe(true);
  expect(model.at(model.position).value).toBe('<');
});

test('earlier annotation changes preserve the centered choice through undo and redo', () => {
  const { model, array, history } = setup(
    String.raw`\begin{alignedat}{3}a&\iff b&c&=d&&\qquad\text{Note}\end{alignedat}`
  );
  model.position = model.offsetOf(array().getCell(0, 3)!.at(-1)!);
  expect(continueAlignedRow(model)).toBe(true);
  expect(replaceAlignedPrefix(model, '<')).toBe(true);
  expect(centerAlignedContinuation(model)).toBe(true);
  const group = array().getCell(0, 0)![1] as ArrayAtom;
  model.position = model.offsetOf(group.getCell(0, 3)!.at(-1)!);
  expect(setRowComment(model, 'Revised')).toBe(true);
  expect(history.undo()).toBe(true);
  expect(history.redo()).toBe(true);
  model.mode = 'math';
  model.position = model.offsetOf(array().getCell(1, 0)![0]);
  expect(moveAlignedContinuation(model, 'deeper')).toBe(true);
  expect(moveAlignedContinuation(model, 'deeper')).toBe(true);
  expect(model.at(model.position).value).toBe('<');
  expect(latex(array())).toContain('Revised');
});

test.each([
  ['a\\coloneq b', '='],
  ['a\\approx b', '\\approx'],
  ['A\\subseteq B', '\\subseteq'],
  ['a\\equiv b', '\\equiv'],
  ['x\\in A\\iff x>0', '\\iff'],
  ['a=1\\Leftarrow b=2', '\\Leftarrow'],
])(
  'natural relation %s yields the expected next operator',
  (source, expected) => {
    const { model } = setup();
    model.root.body = parseLatex(source);
    model.position = model.offsetOf(model.root.body!.at(-1)!);
    expect(continueAlignedRow(model)).toBe(true);
    expect(
      model.at(model.position).command || model.at(model.position).value
    ).toBe(expected);
  }
);
test('membership alone continues at root, never by duplicating membership', () => {
  const { model, array } = setup();
  model.root.body = parseLatex('x\\in A');
  model.position = model.offsetOf(model.root.body!.at(-1)!);
  expect(continueAlignedRow(model)).toBe(true);
  expect(array().getCell(1, 0)).toHaveLength(1);
  expect(model.parentCell).toEqual([1, 0]);
});

test.each([true, false])(
  'selected native lane edit preserves the surviving fragments and undo, split %s',
  (split) => {
    const { model, array, history } = setup(
      String.raw`\begin{alignedat}{1}x&=ab\\&=cd\end{alignedat}`
    );
    const start = model.offsetOf(array().getCell(0, 1)![2]);
    const end = model.offsetOf(array().getCell(1, 1)![2]);
    model.selection = { ranges: [[start, end]], direction: 'backward' };
    history.reset();
    history.snapshot();
    const before = structuredClone(model.getState());
    expect((split ? splitAlignedRow : backspaceAlignedRow)(model)).toBe(true);
    expect(rows(array())).toEqual(
      split
        ? [
            ['x', '=a'],
            ['', '=d'],
          ]
        : [['x', '=ad']]
    );
    expect(model.at(model.position).value).toBe(split ? '=' : 'a');
    expect(history.undo()).toBe(true);
    expect(model.getState()).toEqual(before);
  }
);

test('Tab after a logical operand owns the relation only and cannot cancel authored math', () => {
  const { model, array, history } = setup();
  model.root.body = parseLatex('x=1\\iff y<4');
  model.position = model.offsetOf(model.root.body!.at(-1)!);
  expect(continueAlignedRow(model)).toBe(true);
  const x = parseLatex('x')[0];
  array().addChildrenAfter([x], model.at(model.position));
  model.position = model.offsetOf(x);
  expect(moveAlignedContinuation(model, 'deeper')).toBe(true);
  expect(model.at(model.position).value).toBe('<');
  expect(replaceAlignedPrefix(model, '>')).toBe(true);
  expect(centerAlignedContinuation(model)).toBe(false);
  expect(backspaceAlignedRow(model)).toBe(true);
  expect(backspaceAlignedRow(model)).toBe(false);
  expect(array().getCell(1, 1)!.at(-1)).toBe(x);
  expect(history.undo()).toBe(true);
  expect(model.at(model.position).value).toBe('>');
  expect(centerAlignedContinuation(model)).toBe(false);
});
test('a final membership proposition continues its connector without inferring a membership axis', () => {
  const { model } = setup();
  model.root.body = parseLatex('x>0\\iff x\\in A');
  model.position = model.offsetOf(model.root.body!.at(-1)!);
  expect(continueAlignedRow(model)).toBe(true);
  expect(model.at(model.position).command).toBe('\\iff');
  expect(moveAlignedContinuation(model, 'deeper')).toBe(false);
});

test('Tab continues a definition with equality after a written operand', () => {
  const { model, array } = setup();
  model.root.body = parseLatex('x=1\\iff y\\coloneq 4');
  model.position = model.offsetOf(model.root.body!.at(-1)!);
  expect(continueAlignedRow(model)).toBe(true);
  const x = parseLatex('x')[0];
  array().addChildrenAfter([x], model.at(model.position));
  model.position = model.offsetOf(x);
  expect(moveAlignedContinuation(model, 'deeper')).toBe(true);
  expect(model.at(model.position).value).toBe('=');
});

test('pair edits restore the original selection and history when a snapshot fails', () => {
  const { model, history } = setup();
  const before = structuredClone(model.getState());
  const notified = jest.fn();
  model.contentDidChange = () => {
    if (!model.silenceNotifications) notified();
  };
  jest.spyOn(model.mathfield, 'snapshot').mockImplementationOnce(() => {
    throw new Error('snapshot failed');
  });
  expect(() => addColumnPairAfter(model)).toThrow('snapshot failed');
  expect(model.getState()).toEqual(before);
  expect(history.canUndo()).toBe(false);
  expect(notified).not.toHaveBeenCalled();
});

test('a blocked rule cannot center a row even if it reports its chosen rule', () => {
  const { model, array } = setup();
  model.position = model.offsetOf(array().getCell(0, 1)!.at(-1)!);
  expect(continueAlignedRow(model)).toBe(true);
  const before = structuredClone(model.getState());
  const decide = continuationKernel.decide;
  const spy = jest
    .spyOn(continuationKernel, 'decide')
    .mockImplementation((state, event) => {
      const result = decide(state, event);
      return event.type === 'center'
        ? { ...result, disposition: 'blocked' }
        : result;
    });
  try {
    expect(centerAlignedContinuation(model)).toBe(false);
    expect(model.getState()).toEqual(before);
  } finally {
    spy.mockRestore();
  }
});

test('Tab skips comment characters that cannot be native leap targets', () => {
  const row = 'x&=2&&\\qquad\\text{' + 'a'.repeat(80) + '}';
  const { model, array } = setup(
    '\\begin{alignedat}{2}' +
      Array(100).fill(row).join('\\\\') +
      '\\end{alignedat}'
  );
  model.position = model.offsetOf(array().getCell(0, 1)![2]);
  let textVisits = 0;
  const target = hasNativeTabTarget(model, 'forward', (atom) => {
    if (atom.mode === 'text') textVisits++;
    return atom.type !== 'first' && atom.mode !== 'text';
  });
  expect(target).toBe(false);
  expect(textVisits).toBe(0);
});

test('a refused column inside a fraction preserves redo', () => {
  const { model, history } = setup();
  model.root.body = parseLatex(String.raw`\frac{x}{y}`);
  model.position = model.offsetOf(model.atoms.find((a) => a.value === 'x')!);
  history.snapshot();
  model.root.body = parseLatex('q');
  history.snapshot();
  expect(history.undo()).toBe(true);
  expect(addColumnAfter(model)).toBe(false);
  expect(history.redo()).toBe(true);
  expect(model.root.body![1].value).toBe('q');
});

test('cancelling a centered continuation preserves the next proposition gap', () => {
  const { model, array } = setup(
    String.raw`\begin{gathered}\begin{alignedat}{1}x&=1\end{alignedat}\\[8pt]z\end{gathered}`
  );
  model.position = model.offsetOf(model.atoms.find((a) => a.value === '1')!);
  expect(continueAlignedRow(model)).toBe(true);
  expect(centerAlignedContinuation(model)).toBe(true);
  expect(backspaceAlignedRow(model)).toBe(true);
  expect(array().rowGaps).toEqual([{ dimension: 8, unit: 'pt' }]);
});
