jest.mock('../src/public/mathfield-element', () => ({ MathfieldElement: {} }));
jest.mock('../src/editor/commands', () => ({ register: jest.fn() }));
jest.mock('../src/virtual-keyboard/global', () => ({}));
jest.mock('../src/editor-mathfield/render', () => ({
  requestUpdate: jest.fn(),
}));
import { parseLatex } from '../src/core/parser';
import { Atom } from '../src/core/atom-class';
import { fromJson } from '../src/core/atom';
import { TextModeEditor } from '../src/editor-mathfield/mode-editor-text';
import { getDefaultContext } from '../src/core/context-utils';
import { TextAtom } from '../src/atoms/text';
import { CompositionAtom } from '../src/atoms/composition';
import { ArrayAtom } from '../src/atoms/array';
import { _Model } from '../src/editor-model/model-private';
import { UndoManager } from '../src/editor/undo';
import {
  setRowComment,
  enterRowComment,
  leaveRowComment,
  removeEmptyRowComment,
  continueRowComment,
  continueAlignedRow,
  splitAlignedRow,
  backspaceAlignedRow,
  canBackspaceAlignedRow,
  moveAlignedContinuation,
  canInsertRowCommentText,
  isInRowComment,
} from '../src/editor-model/array';
import { deleteBackward, deleteForward } from '../src/editor-model/delete';
import { validateLatex } from '../src/public/mathlive-ssr';
import { fixtures } from './fixtures/native-editing.json';
const fixture = (id: string) => fixtures.find((f) => f.id === id)!.latex;
const serialize = (atoms: readonly Atom[]) => Atom.serialize(atoms, {});
function setup(source = fixture('FX-13')) {
  const root = new Atom({ type: 'root', mode: 'math' });
  root.body = parseLatex(source);
  const field: any = {
    dirty: true,
    hasEditablePrompts: false,
    context: getDefaultContext(),
    options: { defaultMode: 'math' },
  };
  const model = new _Model(field, 'math', root);
  field.model = model;
  model.contentWillChange = jest.fn(() => true);
  model.contentDidChange = jest.fn();
  model.selectionDidChange = jest.fn();
  const history = new UndoManager(model);
  history.startRecording();
  field.stopCoalescingUndo = () => history.stopCoalescing(model.selection);
  field.snapshot = () => history.snapshot();
  field.stopRecording = () => history.stopRecording();
  field.startRecording = () => history.startRecording();
  field.runStructuralTransaction = (edit: () => void) =>
    history.runStructuralTransaction(edit, () => field.snapshot());
  const array = () =>
    model.root.body!.find((a) => a.type === 'array') as ArrayAtom;
  const select = (row: number, col = 0) => {
    model.position = model.offsetOf(array().getCell(row, col)![0]);
  };
  select(0);
  history.snapshot();
  return { model, array, select, history };
}
const text = (a: ArrayAtom, row: number) =>
  a
    .getCell(row, a.colCount - 1)!
    .filter((a) => a.mode === 'text' && a.type !== 'first')
    .map((a) => a.value)
    .join('');
const json = (a: ArrayAtom) =>
  a.rows.map((r) => r.map((c) => c!.map((a) => a.toJson())));

test('native row comment edit preserves other atoms, pairs, history and logical caret', () => {
  const { model, array, history, select } = setup();
  const before = json(array()),
    original = array().getCell(1, 1)![1];
  const selection = structuredClone(model.selection);
  expect(setRowComment(model, 'Árbol: λ & café')).toBe(true);
  expect(text(array(), 0)).toBe('Árbol: λ & café');
  expect(array().colCount).toBe(4);
  const expected = json(array());
  expected[0][3] = before[0][3];
  expect(expected).toEqual(before);
  expect(array().getCell(1, 1)![1]).toBe(original);
  expect(model.parentCell).toEqual([0, 3]);
  expect(model.at(model.position).value).toBe('é');
  expect(model.at(model.position).mode).toBe('text');
  expect(model.mode).toBe('text');
  expect(history.undo()).toBe(true);
  expect(json(array())).toEqual(before);
  expect(model.selection.ranges).toEqual(selection.ranges);
  expect(model.mode).toBe('math');
  expect(history.redo()).toBe(true);
  expect(text(array(), 0)).toBe('Árbol: λ & café');
  select(1);
  expect(setRowComment(model, 'Z')).toBe(true);
  expect(text(array(), 0)).toBe('Árbol: λ & café');
  expect(text(array(), 1)).toBe('Z');
  expect(setRowComment(model, '')).toBe(true);
  expect(
    array()
      .getCell(1, 3)!
      .map((a) => a.type)
  ).toEqual(['first']);
  expect(array().colCount).toBe(4);
  expect(history.undo()).toBe(true);
  expect(text(array(), 1)).toBe('Z');
});
test.each([
  'Árbol λ & café!',
  '“Curly” ‘quotes’',
  'A  B   C',
  '\\ path \" quote \" space',
  'don\'t "quote"',
  'ASCII',
  'Árbol λ 中 😀 café',
  'A & B # 50% $ {x} \\command_~^',
  'cafe\u0301',
])('literal %s survives an uncached export and fresh edit', (value) => {
  const { model, array } = setup();
  expect(setRowComment(model, value)).toBe(true);
  const exported = serialize([array()]);
  expect(validateLatex(exported)).toEqual([]);
  const fresh = setup(exported);
  expect(text(fresh.array(), 0)).toBe(value);
  fresh.select(1);
  expect(setRowComment(fresh.model, 'Second Ω')).toBe(true);
  expect(text(fresh.array(), 0)).toBe(value);
  expect(text(array(), 1)).toBe('A longer explanatory comment');
  expect(text(parseLatex(serialize([fresh.array()]))[0] as ArrayAtom, 1)).toBe(
    'Second Ω'
  );
});
test('empty authored final pair can acquire and lose a comment without losing slots', () => {
  const { model, array } = setup(fixture('FX-11'));
  expect(setRowComment(model, 'Created')).toBe(true);
  expect(array().colCount).toBe(6);
  expect(text(array(), 0)).toBe('Created');
  expect(setRowComment(model, '')).toBe(true);
  const fresh = parseLatex(serialize([array()]))[0] as ArrayAtom;
  expect(fresh.colCount).toBe(6);
  expect(fresh.rowCount).toBe(2);
  expect(fresh.getCell(0, 5)!.length).toBe(1);
});
test.each([
  '\\begin{alignedat}{1}a&=b\\end{alignedat}',
  '\\begin{alignedat}{2}a&=b&&=c\\end{alignedat}',
  '\\begin{pmatrix}a&b\\end{pmatrix}',
])('math-only fields reject comment mutation: %s', (source) => {
  const { model, array, history } = setup(source),
    before = serialize([array()]);
  expect(setRowComment(model, 'Unsafe')).toBe(false);
  expect(serialize([array()])).toBe(before);
  expect(history.canUndo()).toBe(false);
});
test('veto, stale state, identical text and invalid input leave native history unchanged', () => {
  const { model, array, history } = setup();
  expect(setRowComment(model, 'Short')).toBe(false);
  expect(setRowComment(model, 'new\nrow')).toBe(false);
  expect(setRowComment(model, 'x'.repeat(4097))).toBe(false);
  const before = serialize([array()]);
  model.contentWillChange = jest.fn(() => false);
  expect(setRowComment(model, 'Vetoed')).toBe(false);
  expect(serialize([array()])).toBe(before);
  expect(history.canUndo()).toBe(false);
  model.contentWillChange = jest.fn(() => {
    model.position = model.offsetOf(array().getCell(1, 0)![0]);
    return true;
  });
  expect(setRowComment(model, 'Stale')).toBe(false);
  expect(serialize([array()])).toBe(before);
});
test('bounded 4096-character literal is measured through source export/reimport', () => {
  const { model, array } = setup();
  const value = 'x'.repeat(4096);
  expect(setRowComment(model, value)).toBe(true);
  expect(text(parseLatex(serialize([array()]))[0] as ArrayAtom, 0)).toBe(value);
});

test('uniform comment style is preserved; mixed-style replacement is refused', () => {
  const styled = setup(
    '\\begin{alignedat}{2}a&=b&&\\qquad\\textbf{Bold}\\end{alignedat}'
  );
  expect(setRowComment(styled.model, 'New')).toBe(true);
  expect(
    styled
      .array()
      .getCell(0, 3)!
      .filter((a) => a.mode === 'text')
      .every((a) => a.style.fontSeries === 'b')
  ).toBe(true);
  const fresh = setup(serialize([styled.array()]));
  expect(setRowComment(fresh.model, 'Again')).toBe(true);
  const mixed = setup(
    '\\begin{alignedat}{2}a&=b&&\\qquad\\text{Plain }\\textbf{Bold}\\end{alignedat}'
  );
  const before = serialize([mixed.array()]);
  expect(setRowComment(mixed.model, 'Flattened')).toBe(false);
  expect(serialize([mixed.array()])).toBe(before);
  expect(setRowComment(mixed.model, '')).toBe(true);
  expect(text(mixed.array(), 0)).toBe('');
});
test('inner matrix context cannot redirect a comment command to an outer row', () => {
  const { model, array } = setup(fixture('FX-07'));
  const inner = array().children.find((a) => a.type === 'array') as ArrayAtom;
  model.position = model.offsetOf(inner.getCell(0, 0)![0]);
  const before = serialize([array()]);
  expect(setRowComment(model, 'Wrong scope')).toBe(false);
  expect(serialize([array()])).toBe(before);
});

test('ambiguous group padding, another mathematical row and pending LaTeX are refused', () => {
  for (const source of [
    '\\begin{alignedat}{2}a&=b&&\\qquad\\text{A}\\\\c&=d&&\\quad\\text{B}\\end{alignedat}',
    '\\begin{alignedat}{2}a&=b&&\\\\c&=d&&=e\\end{alignedat}',
  ]) {
    const { model, array } = setup(source),
      before = serialize([array()]);
    expect(setRowComment(model, 'Unsafe')).toBe(false);
    expect(serialize([array()])).toBe(before);
  }
  const { model, array } = setup();
  model.mode = 'latex';
  const before = serialize([array()]);
  expect(setRowComment(model, 'Pending')).toBe(false);
  expect(serialize([array()])).toBe(before);
});

test('ASCII grave characters survive text serialization without typographic substitution', () => {
  const { model, array } = setup();
  expect(setRowComment(model, '`literal`')).toBe(true);
  expect(text(parseLatex(serialize([array()]))[0] as ArrayAtom, 0)).toBe(
    '`literal`'
  );
});

test('pending native composition is retained without moving it into a comment', () => {
  const { model, array, history } = setup();
  const pending = new CompositionAtom('未');
  const first = array().getCell(0, 0)![0];
  array().addChildrenAfter([pending], first);
  model.position = model.offsetOf(pending);
  const selection = structuredClone(model.selection),
    comment = text(array(), 0);
  expect(setRowComment(model, 'Interrupt')).toBe(false);
  expect(model.selection).toEqual(selection);
  expect(pending.parentBranch).toEqual([0, 0]);
  expect(text(array(), 0)).toBe(comment);
  expect(history.canUndo()).toBe(false);
});

test('literal control-space serialization still follows an edited atom value', () => {
  const atom = new TextAtom('\\ ', ' ', {});
  expect(atom._serialize({ defaultMode: 'text' })).toBe('\\ ');
  atom.value = 'x';
  atom.isDirty = true;
  expect(atom._serialize({ defaultMode: 'text' })).toBe('x');
});

test('literal exclamation export does not redefine the native negative-space command', () => {
  const atoms = parseLatex('\\text{A\\!B}');
  expect(atoms.some((a) => a.type === 'spacing' && a.command === '\\!')).toBe(
    true
  );
  expect(atoms.some((a) => a.value === '!')).toBe(false);
});

test.each(['\u2028', '\u2029'])(
  'Unicode separator U+%s is rejected without changing native state',
  (separator) => {
    const { model, array, history } = setup();
    // Exercise both an initial history and a nonempty redo branch.
    for (const withRedo of [false, true]) {
      if (withRedo) {
        expect(setRowComment(model, 'Temporary Ω')).toBe(true);
        expect(history.undo()).toBe(true);
      }
      const source = serialize([array()]);
      const atoms = json(array());
      const selection = structuredClone(model.selection);
      const mode = model.mode;
      const canUndo = history.canUndo();
      const canRedo = history.canRedo();
      expect(setRowComment(model, `A${separator}B`)).toBe(false);
      expect(serialize([array()])).toBe(source);
      expect(json(array())).toEqual(atoms);
      expect(model.selection).toEqual(selection);
      expect(model.mode).toBe(mode);
      expect(history.canUndo()).toBe(canUndo);
      expect(history.canRedo()).toBe(canRedo);
      if (withRedo) {
        expect(history.redo()).toBe(true);
        expect(text(array(), 0)).toBe('Temporary Ω');
      }
    }
  }
);

test('native comment entry creates a real empty text pair, preserves math and has exact one-step history', () => {
  const { model, array, history } = setup(
    '\\begin{alignedat}{1}x&=1\\\\&=2\\end{alignedat}'
  );
  model.position = model.offsetOf(array().getCell(1, 1)!.at(-1)!);
  history.reset();
  history.snapshot();
  const before = structuredClone(model.getState());
  const original = array().rows.map((r) => r.map((c) => c!.slice(1)));
  expect(enterRowComment(model)).toBe(true);
  expect(array().colCount).toBe(4);
  expect(model.mode).toBe('text');
  expect(model.parentCell).toEqual([1, 3]);
  expect(
    array()
      .getCell(1, 3)!
      .map((a) => [a.type, a.mode, a.value])
  ).toEqual([
    ['first', 'math', undefined],
    ['spacing', 'math', undefined],
    ['text', 'text', ''],
  ]);
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 2; c++)
      expect(array().getCell(r, c)!.slice(1)).toEqual(original[r][c]);
  }
  const after = structuredClone(model.getState());
  expect(history.undo()).toBe(true);
  expect(model.getState()).toEqual(before);
  expect(history.canUndo()).toBe(false);
  expect(history.redo()).toBe(true);
  expect(model.getState()).toEqual(after);
});

test('native comment reuse and return preserve actual text and do not add an undo entry', () => {
  const { model, array, history } = setup();
  model.position = model.offsetOf(array().getCell(0, 1)!.at(-1)!);
  history.reset();
  history.snapshot();
  const before = json(array());
  expect(enterRowComment(model)).toBe(true);
  expect(model.mode).toBe('text');
  expect(text(array(), 0)).toBe('Short');
  expect(leaveRowComment(model)).toBe(true);
  expect(model.mode).toBe('math');
  expect(model.parentCell).toEqual([0, 1]);
  expect(json(array())).toEqual(before);
  expect(history.canUndo()).toBe(false);
  expect(enterRowComment(model)).toBe(true);
  expect(text(array(), 0)).toBe('Short');
  expect(history.canUndo()).toBe(false);
});

test('Backspace removal of a real empty comment restores math end and preserves native undo and meaningful cells', () => {
  const { model, array, history } = setup(
    '\\begin{alignedat}{2}x&=1&&\\qquad\\text{}\\end{alignedat}'
  );
  model.position = model.offsetOf(array().getCell(0, 3)!.at(-1)!);
  model.mode = 'text';
  history.reset();
  history.snapshot();
  const before = structuredClone(model.getState());
  expect(removeEmptyRowComment(model)).toBe(true);
  expect(array().colCount).toBe(2);
  expect(model.mode).toBe('math');
  expect(model.position).toBe(model.offsetOf(array().getCell(0, 1)!.at(-1)!));
  const after = structuredClone(model.getState());
  expect(history.undo()).toBe(true);
  expect(model.getState()).toEqual(before);
  expect(history.redo()).toBe(true);
  expect(model.getState()).toEqual(after);
});

test('Enter inside a comment retains the whole annotation on its original row and creates only its native math continuation', () => {
  const { model, array, history } = setup(
    '\\begin{alignedat}{2}x&=1&&\\qquad\\text{Keep all}\\\\y&=2&&\\qquad\\text{Other}\\end{alignedat}'
  );
  const original = array().rows.map((r) => r.map((c) => c!.slice(1)));
  model.position = model.offsetOf(array().getCell(0, 3)![4]);
  model.mode = 'text';
  history.reset();
  history.snapshot();
  const before = structuredClone(model.getState());
  expect(continueRowComment(model)).toBe(true);
  expect(model.mode).toBe('math');
  expect(array().rowCount).toBe(3);
  expect(text(array(), 0)).toBe('Keep all');
  expect(array().getCell(1, 3)).toHaveLength(1);
  expect(array().getCell(1, 1)![1].value).toBe('=');
  expect(model.position).toBe(model.offsetOf(array().getCell(1, 1)![1]));
  for (let c = 0; c < 4; c++) {
    expect(array().getCell(0, c)!.slice(1)).toEqual(original[0][c]);
    expect(array().getCell(2, c)!.slice(1)).toEqual(original[1][c]);
  }
  const after = structuredClone(model.getState());
  expect(history.undo()).toBe(true);
  expect(model.getState()).toEqual(before);
  expect(history.canUndo()).toBe(false);
  expect(history.redo()).toBe(true);
  expect(model.getState()).toEqual(after);
});

test('native comment text input is literal Unicode, including dollars, braces and backslashes, with uncached fresh source', () => {
  const { model, array, history } = setup(
    '\\begin{alignedat}{2}x&=1&&\\qquad\\text{}\\end{alignedat}'
  );
  model.position = model.offsetOf(array().getCell(0, 3)!.at(-1)!);
  model.mode = 'text';
  history.reset();
  history.snapshot();
  const before = structuredClone(model.getState()),
    value = 'Árbol λ & café $ {x} \\command_~^ 😀';
  expect(new TextModeEditor().insert(model, value)).toBe(true);
  model.mathfield.snapshot();
  expect(text(array(), 0)).toBe(value);
  expect(
    array()
      .getCell(0, 3)!
      .slice(2)
      .every((a) => a.mode === 'text')
  ).toBe(true);
  const source = serialize([array()]),
    fresh = setup(source);
  expect(text(fresh.array(), 0)).toBe(value);
  expect(history.undo()).toBe(true);
  expect(model.getState()).toEqual(before);
});

test.each(['A\u2028B', 'A\u2029B', 'A\nB', 'A\tB', 'x'.repeat(4097)])(
  'native comment input and paste reject non-roundtrippable or over-bound content before mutation: %j',
  (value) => {
    for (const paste of [false, true]) {
      const { model, array, history } = setup();
      model.position = model.offsetOf(array().getCell(0, 3)!.at(-1)!);
      model.mode = 'text';
      history.reset();
      history.snapshot();
      const before = structuredClone(model.getState());
      (model.contentWillChange as jest.Mock).mockClear();
      const editor = new TextModeEditor();
      expect(
        paste
          ? editor.onPaste(model.mathfield, value)
          : editor.insert(model, value)
      ).toBe(false);
      expect(model.getState()).toEqual(before);
      expect(history.canUndo()).toBe(false);
      expect(model.contentWillChange).not.toHaveBeenCalled();
    }
  }
);

test('comment insertion bound counts retained and replaced Unicode text rather than silently truncating', () => {
  const { model, array, history } = setup();
  expect(setRowComment(model, 'a'.repeat(4096))).toBe(true);
  history.reset();
  history.snapshot();
  const before = structuredClone(model.getState());
  const editor = new TextModeEditor();
  expect(editor.insert(model, 'b')).toBe(false);
  expect(model.getState()).toEqual(before);
  expect(history.canUndo()).toBe(false);
  const cell = array().getCell(0, 3)!;
  model.setSelection(
    model.offsetOf(cell.at(-2)!),
    model.offsetOf(cell.at(-1)!)
  );
  expect(editor.insert(model, 'b')).toBe(true);
  expect(text(array(), 0)).toBe('a'.repeat(4095) + 'b');
});

test('native comment input refuses stale callbacks while retaining their actual selection/mode effects', () => {
  const { model, array, history } = setup();
  model.position = model.offsetOf(array().getCell(0, 3)!.at(-1)!);
  model.mode = 'text';
  history.reset();
  history.snapshot();
  const source = serialize([array()]);
  model.contentWillChange = jest.fn(() => {
    model.mode = 'math';
    model.position = model.offsetOf(array().getCell(1, 1)!.at(-1)!);
    return true;
  });
  expect(new TextModeEditor().insert(model, 'X')).toBe(false);
  expect(serialize([array()])).toBe(source);
  expect(model.mode).toBe('math');
  expect(model.position).toBe(model.offsetOf(array().getCell(1, 1)!.at(-1)!));
  expect(history.canUndo()).toBe(false);
});

test('native literal comment paste is one vetoable transaction with snapshot-failure rollback', () => {
  const { model, array, history } = setup();
  model.position = model.offsetOf(array().getCell(0, 3)!.at(-1)!);
  model.mode = 'text';
  history.reset();
  history.snapshot();
  const before = structuredClone(model.getState());
  const editor = new TextModeEditor();
  model.contentWillChange = jest.fn(() => false);
  expect(editor.onPaste(model.mathfield, '$x$')).toBe(false);
  expect(model.getState()).toEqual(before);
  model.contentWillChange = jest.fn(() => true);
  (model.mathfield as any).isSelectionEditable = false;
  expect(editor.insert(model, 'X')).toBe(false);
  expect(model.getState()).toEqual(before);
  (model.mathfield as any).isSelectionEditable = true;
  (model.mathfield as any).snapshot = () => {
    throw Error('COMMENT_PASTE_SNAPSHOT_FAULT');
  };
  expect(() => editor.onPaste(model.mathfield, '$x$')).toThrow(
    'COMMENT_PASTE_SNAPSHOT_FAULT'
  );
  expect(model.getState()).toEqual(before);
  expect(history.canUndo()).toBe(false);
  expect(model.silenceNotifications).toBe(false);
});

test('comment Enter in a wider authored layout remembers only its explicitly chosen last math axis through undo redo', () => {
  const { model, array, history } = setup(
    '\\begin{alignedat}{4}a&=b&c&=d&e&=f&&\\text{Keep}\\end{alignedat}'
  );
  model.position = model.offsetOf(array().getCell(0, 7)!.at(-1)!);
  model.mode = 'text';
  history.reset();
  history.snapshot();
  const before = structuredClone(model.getState());
  expect(continueRowComment(model)).toBe(true);
  expect(array().generatedContinuation!.lanePrefixes).toEqual([
    { col: 5, prefix: { type: 'mrel', value: '=' } },
  ]);
  const after = structuredClone(model.getState());
  expect(history.undo()).toBe(true);
  expect(model.getState()).toEqual(before);
  expect(history.redo()).toBe(true);
  expect(model.getState()).toEqual(after);
});

test('comment entry preserves authored final math cells, and refuses an unknown final role at the finite pair bound without history', () => {
  const { model, array, history } = setup(
    '\\begin{alignedat}{2}a&=b&&=c\\end{alignedat}'
  );
  model.position = model.offsetOf(array().getCell(0, 3)!.at(-1)!);
  history.reset();
  history.snapshot();
  const original = array().rows[0].map((c) => c!.slice(1)),
    before = structuredClone(model.getState());
  expect(enterRowComment(model)).toBe(true);
  expect(array().colCount).toBe(6);
  for (let c = 0; c < 4; c++)
    expect(array().getCell(0, c)!.slice(1)).toEqual(original[c]);
  expect(history.undo()).toBe(true);
  expect(model.getState()).toEqual(before);
  const bounded = setup(
    '\\begin{alignedat}{4}a&=b&c&=d&e&=f&g&\\text{h}\\end{alignedat}'
  );
  bounded.model.position = bounded.model.offsetOf(
    bounded.array().getCell(0, 7)!.at(-1)!
  );
  bounded.history.reset();
  bounded.history.snapshot();
  const exact = structuredClone(bounded.model.getState());
  expect(enterRowComment(bounded.model)).toBe(false);
  expect(bounded.model.getState()).toEqual(exact);
  expect(bounded.history.canUndo()).toBe(false);
});

test('removing one empty comment preserves another row’s explicit empty role and every mathematical cell', () => {
  const { model, array, history } = setup(
    '\\begin{alignedat}{2}x&=1&&\\text{}\\\\y&=2&&\\text{}\\end{alignedat}'
  );
  model.position = model.offsetOf(array().getCell(1, 3)!.at(-1)!);
  model.mode = 'text';
  history.reset();
  history.snapshot();
  const before = structuredClone(model.getState()),
    retained = array().getCell(0, 3)![1];
  expect(removeEmptyRowComment(model)).toBe(true);
  expect(array().colCount).toBe(4);
  expect(array().getCell(0, 3)![1]).toBe(retained);
  expect(array().getCell(1, 3)).toHaveLength(1);
  expect(history.undo()).toBe(true);
  expect(model.getState()).toEqual(before);
});

test('comment input retains nondefault text styling and discriminates a style-loss mutation through fresh source', () => {
  const { model, array } = setup(
    '\\begin{alignedat}{2}x&=1&&\\text{}\\end{alignedat}'
  );
  model.position = model.offsetOf(array().getCell(0, 3)!.at(-1)!);
  model.mode = 'text';
  const style = { fontSeries: 'b' as const, fontShape: 'it' as const };
  expect(new TextModeEditor().insert(model, '$X$', { style })).toBe(true);
  const typed = array()
    .getCell(0, 3)!
    .filter((a) => a.mode === 'text' && a.value !== '');
  for (const a of typed) expect(a.style).toMatchObject(style);
  const fresh = setup(serialize([array()]));
  const letters = fresh
    .array()
    .getCell(0, 3)!
    .filter((a) => a.mode === 'text' && a.value !== '');
  expect(letters.map((a) => a.value).join('')).toBe('$X$');
  for (const a of letters) expect(a.style).toMatchObject(style);
  const actual = letters[1].toJson();
  letters[1].applyStyle({ fontSeries: 'm', fontShape: 'n' });
  expect(letters[1].toJson()).not.toEqual(actual);
});

test('chosen centered-root comment is a native trailing text zone without unused mathematical cells', () => {
  const { model, array, history } = setup(
    '\\begin{gathered}x=1\\\\q+1\\end{gathered}'
  );
  const original = array().getCell(1, 0)!.slice(1);
  model.position = model.offsetOf(original.at(-1)!);
  history.reset();
  history.snapshot();
  const before = structuredClone(model.getState());
  expect(enterRowComment(model)).toBe(true);
  expect(array().colCount).toBe(1);
  expect(array().environmentName).toBe('gathered');
  expect(model.mode).toBe('text');
  expect(
    array()
      .getCell(1, 0)!
      .slice(1, original.length + 1)
  ).toEqual(original);
  expect(array().getCell(1, 0)!.at(-1)!.type).toBe('text');
  expect(array().getCell(1, 0)!.at(-1)!.value).toBe('');
  expect(model.root.children.filter((a) => a.type === 'array')).toHaveLength(1);
  const after = structuredClone(model.getState());
  expect(history.undo()).toBe(true);
  expect(model.getState()).toEqual(before);
  expect(history.canUndo()).toBe(false);
  expect(history.redo()).toBe(true);
  expect(model.getState()).toEqual(after);
  expect(removeEmptyRowComment(model)).toBe(true);
  expect(model.getState()).toEqual(before);
});

test('Enter from a centered-root comment keeps root and its entire annotation instead of inferring an equality axis', () => {
  const { model, array, history } = setup(
    '\\begin{gathered}x=1\\qquad\\text{Keep all}\\\\q+1\\end{gathered}'
  );
  const original = array().getCell(0, 0)!.slice(1);
  model.position = model.offsetOf(original.at(-2)!);
  model.mode = 'text';
  history.reset();
  history.snapshot();
  const before = structuredClone(model.getState());
  expect(continueRowComment(model)).toBe(true);
  expect(model.mode).toBe('math');
  expect(array().rowCount).toBe(3);
  expect(array().colCount).toBe(1);
  expect(array().getCell(0, 0)!.slice(1)).toEqual(original);
  expect(array().getCell(1, 0)).toHaveLength(1);
  expect(model.position).toBe(model.offsetOf(array().getCell(1, 0)![0]));
  expect(history.undo()).toBe(true);
  expect(model.getState()).toEqual(before);
});

for (const veto of ['readonly', 'beforeinput', 'stale', 'snapshot'] as const) {
  test('centered root comment creation rejects or rolls back ' + veto, () => {
    const { model, array, history } = setup(
      '\\begin{gathered}x=1\\\\q+1\\end{gathered}'
    );
    model.position = model.offsetOf(array().getCell(1, 0)!.at(-1)!);
    history.reset();
    history.snapshot();
    const before = structuredClone(model.getState());
    if (veto === 'readonly')
      (model.mathfield as any).isSelectionEditable = false;
    if (veto === 'beforeinput') model.contentWillChange = jest.fn(() => false);
    if (veto === 'stale') {
      model.contentWillChange = jest.fn(() => {
        model.position--;
        return true;
      });
    }
    if (veto === 'snapshot') {
      (model.mathfield as any).snapshot = () => {
        throw Error('ROOT_COMMENT_SNAPSHOT');
      };
    }
    if (veto === 'snapshot')
      expect(() => enterRowComment(model)).toThrow('ROOT_COMMENT_SNAPSHOT');
    else expect(enterRowComment(model)).toBe(false);
    const expected = structuredClone(before);
    if (veto === 'stale') expected.selection = model.getState().selection;
    expect(model.getState()).toEqual(expected);
    expect(history.canUndo()).toBe(false);
  });
}

test('root comment role does not consume mathematical text and replacement guards count only the annotation', () => {
  const { model, array, history } = setup(
    '\\begin{gathered}\\text{kg}+1\\qquad\\text{Keep}\\\\q+1\\end{gathered}'
  );
  const cell = array().getCell(0, 0)!;
  model.position = model.offsetOf(cell[1]);
  model.mode = 'text';
  const before = structuredClone(model.getState());
  expect(leaveRowComment(model)).toBe(false);
  expect(continueRowComment(model)).toBe(false);
  expect(model.getState()).toEqual(before);
  model.position = model.offsetOf(cell.at(-1)!);
  history.reset();
  history.snapshot();
  expect(new TextModeEditor().insert(model, '\u2028')).toBe(false);
  expect(history.canUndo()).toBe(false);
  expect(new TextModeEditor().insert(model, ' $ Ω')).toBe(true);
  expect(text(array(), 0)).toBe('kgKeep $ Ω');
});

for (const row of [0, 1]) {
  test(
    'centered-root comment continuation and blank cleanup retain exact gaps/math end: row ' +
      row,
    () => {
      const { model, array, history } = setup(
        '\\begin{gathered}x=1\\qquad\\text{Keep}\\\\[3pt]q+1\\qquad\\text{Other}\\end{gathered}'
      );
      const cell = array().getCell(row, 0)!;
      const mathEnd = cell.find((a) => a.type === 'spacing')!.leftSibling!;
      model.position = model.offsetOf(mathEnd);
      history.reset();
      history.snapshot();
      const before = structuredClone(model.getState());
      expect(continueAlignedRow(model)).toBe(true);
      expect(backspaceAlignedRow(model)).toBe(true);
      expect(model.getState()).toEqual(before);
      expect(history.undo()).toBe(true);
      expect(array().rowCount).toBe(3);
      expect(history.undo()).toBe(true);
      expect(model.getState()).toEqual(before);
    }
  );
}

test('root mid-math split keeps annotation on original; join retains native comment atoms in row order', () => {
  const { model, array, history } = setup(
    '\\begin{gathered}x=12\\qquad\\text{First}\\\\q+1\\qquad\\text{Second}\\end{gathered}'
  );
  model.position = model.offsetOf(
    array()
      .getCell(0, 0)!
      .find((a) => a.value === '1')!
  );
  history.reset();
  history.snapshot();
  const before = structuredClone(model.getState()),
    originalText = array()
      .getCell(0, 0)!
      .filter((a) => a.mode === 'text');
  expect(splitAlignedRow(model)).toBe(true);
  expect(array().rowCount).toBe(3);
  expect(text(array(), 0)).toBe('First');
  expect(text(array(), 1)).toBe('');
  expect(serialize(array().getCell(1, 0)!.slice(1))).toBe('2');
  expect(backspaceAlignedRow(model)).toBe(true);
  expect(model.getState()).toEqual(before);
  expect(
    array()
      .getCell(0, 0)!
      .filter((a) => a.mode === 'text')
  ).toEqual(originalText);
  model.position = model.offsetOf(array().getCell(1, 0)![0]);
  const joinBefore = structuredClone(model.getState());
  const secondText = array()
    .getCell(1, 0)!
    .filter((a) => a.mode === 'text');
  expect(backspaceAlignedRow(model)).toBe(true);
  expect(array().rowCount).toBe(1);
  expect(text(array(), 0)).toBe('First Second');
  expect(
    array()
      .getCell(0, 0)!
      .filter((a) => a.mode === 'text' && a.value !== ' ')
  ).toEqual([...originalText, ...secondText]);
  expect(model.at(model.position).value).toBe('2');
  expect(history.undo()).toBe(true);
  expect(model.getState()).toEqual(joinBefore);
});

test('root literal symbols retain an identifiable text tail after native export/import', () => {
  const { model, array } = setup('\\begin{gathered}x=1\\\\q+1\\end{gathered}');
  model.position = model.offsetOf(array().getCell(1, 0)!.at(-1)!);
  expect(enterRowComment(model)).toBe(true);
  expect(new TextModeEditor().insert(model, 'Árbol $ & Ω')).toBe(true);
  const source = serialize([array()]),
    fresh = setup(source);
  const cell = fresh.array().getCell(1, 0)!;
  fresh.model.position = fresh.model.offsetOf(
    cell.find((a) => a.value === '1')!
  );
  expect(enterRowComment(fresh.model)).toBe(true);
  expect(fresh.model.mode).toBe('text');
  expect(new TextModeEditor().insert(fresh.model, '!')).toBe(true);
  expect(text(fresh.array(), 1)).toBe('Árbol $ & Ω!');
});

test('joining imported long root annotations preserves every character instead of truncating at the literal input limit', () => {
  const a = 'A'.repeat(2500),
    b = 'Ω'.repeat(2500);
  const { model, array, history } = setup(
    '\\begin{gathered}x=1\\qquad\\text{' +
      a +
      '}\\\\q+1\\qquad\\text{' +
      b +
      '}\\end{gathered}'
  );
  model.position = model.offsetOf(array().getCell(1, 0)![0]);
  history.reset();
  history.snapshot();
  const before = structuredClone(model.getState());
  expect(backspaceAlignedRow(model)).toBe(true);
  expect(text(array(), 0)).toBe(a + ' ' + b);
  expect(history.undo()).toBe(true);
  expect(model.getState()).toEqual(before);
});

for (const row of [0, 1]) {
  for (const explicit of [false, true]) {
    test(
      'native sparse root row-gap history remains exact across annotated Enter/Backspace: ' +
        row +
        '/' +
        explicit,
      () => {
        const { model, array, history } = setup(
          '\\begin{gathered}x=1\\qquad\\text{Keep}\\\\q+1\\qquad\\text{Other}\\end{gathered}'
        );
        array().rowGaps = explicit ? [{ dimension: 3, unit: 'pt' }] : [];
        array().isDirty = true;
        const cell = array().getCell(row, 0)!;
        model.position = model.offsetOf(
          cell.find((a) => a.type === 'spacing')!.leftSibling!
        );
        history.reset();
        history.snapshot();
        const before = structuredClone(model.getState());
        expect(continueAlignedRow(model)).toBe(true);
        expect(backspaceAlignedRow(model)).toBe(true);
        expect(model.getState()).toEqual(before);
        expect(history.undo()).toBe(true);
        expect(history.undo()).toBe(true);
        expect(model.getState()).toEqual(before);
      }
    );
  }
}

for (const centered of [false, true]) {
  for (const literal of [
    'A\u00a0B',
    'a\'"`b',
    'a~^_#%&${}\\b',
    'A  B ',
    '😀 𝑥 e\u0301',
    'A\u2009B\u200bC',
  ]) {
    test(
      'literal comment Unicode/punctuation survives native fresh source and retains its role: ' +
        centered +
        '/' +
        JSON.stringify(literal),
      () => {
        const source = centered
          ? '\\begin{gathered}x=1\\qquad\\text{}\\end{gathered}'
          : '\\begin{alignedat}{2}x&=1&&\\qquad\\text{}\\end{alignedat}';
        const { model, array } = setup(source),
          col = centered ? 0 : 3;
        model.position = model.offsetOf(array().getCell(0, col)!.at(-1)!);
        model.mode = 'text';
        const style = { fontSeries: 'b' as const, fontShape: 'it' as const };
        expect(new TextModeEditor().insert(model, literal, { style })).toBe(
          true
        );
        const latex = serialize([array()]),
          fresh = setup(latex);
        expect(text(fresh.array(), 0)).toBe(literal);
        const atoms = fresh
          .array()
          .getCell(0, col)!
          .filter((a) => a.mode === 'text' && a.value !== '');
        for (const a of atoms) expect(a.style).toMatchObject(style);
        fresh.model.position = fresh.model.offsetOf(
          fresh.array().getCell(0, col)!.at(-1)!
        );
        fresh.model.mode = 'text';
        expect(leaveRowComment(fresh.model)).toBe(true);
        expect(enterRowComment(fresh.model)).toBe(true);
        expect(new TextModeEditor().insert(fresh.model, '!')).toBe(true);
        expect(text(fresh.array(), 0)).toBe(literal + '!');
      }
    );
  }
}

test('four occupied native math pairs admit a trailing comment without another pair and preserve native history', () => {
  const { model, array, history } = setup(
    '\\begin{alignedat}{4}a&=1&b&=2&c&=3&d&=4\\\\w&=5&x&=6&y&=7&z&=8\\end{alignedat}'
  );
  model.position = model.offsetOf(array().getCell(0, 7)!.at(-1)!);
  history.reset();
  history.snapshot();
  const before = structuredClone(model.getState()),
    cells = array().rows.map((r) => r.map((c) => c!.slice(1)));
  expect(enterRowComment(model)).toBe(true);
  expect(array().colCount).toBe(8);
  expect(array().rowCount).toBe(2);
  expect(model.mode).toBe('text');
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 8; c++) {
      expect(
        array()
          .getCell(r, c)!
          .slice(1, 1 + cells[r][c].length)
      ).toEqual(cells[r][c]);
    }
  }
  const empty = structuredClone(model.getState());
  expect(removeEmptyRowComment(model)).toBe(true);
  expect(model.getState()).toEqual(before);
  expect(history.undo()).toBe(true);
  expect(model.getState()).toEqual(empty);
  expect(new TextModeEditor().insert(model, 'Keep Ω')).toBe(true);
  const typed = structuredClone(model.getState());
  expect(continueRowComment(model)).toBe(true);
  expect(array().rowCount).toBe(3);
  expect(array().colCount).toBe(8);
  expect(
    array()
      .getCell(1, 7)!
      .slice(1)
      .map((a) => a.toJson())
  ).toEqual([{ type: 'mrel', value: '=' }]);
  expect(text(array(), 0)).toBe('Keep Ω');
  expect(text(array(), 2)).toBe('');
  expect(history.undo()).toBe(true);
  expect(model.getState()).toEqual(typed);
  expect(history.redo()).toBe(true);
  expect(model.at(model.position).value).toBe('=');
});

for (const middle of [false, true]) {
  test(
    'last native math axis Enter retains its inline annotation at math end or mid-cell: ' +
      middle,
    () => {
      const { model, array, history } = setup(
        '\\begin{alignedat}{4}a&=1&b&=2&c&=3&d&=45\\qquad\\text{Keep}\\end{alignedat}'
      );
      const cell = array().getCell(0, 7)!,
        target = cell.find((a) => a.value === (middle ? '4' : '5'))!;
      model.position = model.offsetOf(target);
      history.reset();
      history.snapshot();
      const before = structuredClone(model.getState());
      expect(middle ? splitAlignedRow(model) : continueAlignedRow(model)).toBe(
        true
      );
      expect(array().rowCount).toBe(2);
      expect(array().colCount).toBe(8);
      expect(text(array(), 0)).toBe('Keep');
      expect(
        array()
          .getCell(1, 7)!
          .slice(1)
          .map((a) => a.toJson())
      ).toEqual(
        middle
          ? [{ type: 'mrel', value: '=' }, '5']
          : [{ type: 'mrel', value: '=' }]
      );
      expect(history.undo()).toBe(true);
      expect(model.getState()).toEqual(before);
      const full = structuredClone(model.getState());
      expect(history.redo()).toBe(true);
      expect(history.undo()).toBe(true);
      expect(model.getState()).toEqual(full);
    }
  );
}

for (const centered of [false, true]) {
  test(
    'explicit setRowComment creates/replaces/removes native inline text with one native undo and no extra columns: ' +
      centered,
    () => {
      const { model, array, history } = setup(
        centered
          ? '\\begin{gathered}x=1\\end{gathered}'
          : '\\begin{alignedat}{4}a&=1&b&=2&c&=3&d&=4\\end{alignedat}'
      );
      history.reset();
      history.snapshot();
      const before = structuredClone(model.getState()),
        count = array().colCount;
      expect(setRowComment(model, 'Árbol $ & Ω')).toBe(true);
      expect(array().colCount).toBe(count);
      expect(text(array(), 0)).toBe('Árbol $ & Ω');
      const created = structuredClone(model.getState());
      expect(history.undo()).toBe(true);
      expect(model.getState()).toEqual(before);
      expect(history.canUndo()).toBe(false);
      expect(history.redo()).toBe(true);
      expect(model.getState()).toEqual(created);
      expect(setRowComment(model, 'Second')).toBe(true);
      expect(text(array(), 0)).toBe('Second');
      expect(setRowComment(model, '')).toBe(true);
      expect(text(array(), 0)).toBe('');
      expect(array().colCount).toBe(count);
      expect(history.undo()).toBe(true);
      expect(text(array(), 0)).toBe('Second');
    }
  );
}

test('earlier mathematical lane split retains the final inline annotation and returns to the last actual prefix', () => {
  const { model, array, history } = setup(
    '\\begin{alignedat}{4}a&=12&b&=3&c&=4&d&=5\\qquad\\text{Keep}\\end{alignedat}'
  );
  model.position = model.offsetOf(
    array()
      .getCell(0, 1)!
      .find((a) => a.value === '1')!
  );
  history.reset();
  history.snapshot();
  const before = structuredClone(model.getState());
  expect(splitAlignedRow(model)).toBe(true);
  const divided = structuredClone(model.getState());
  expect(history.undo()).toBe(true);
  expect(model.getState()).toEqual(before);
  expect(history.redo()).toBe(true);
  expect(model.getState()).toEqual(divided);
  expect(text(array(), 0)).toBe('Keep');
  expect(text(array(), 1)).toBe('');
  expect(
    array()
      .getCell(0, 7)!
      .slice(1)
      .map((a) => a.type)
  ).toEqual(['spacing', 'text', 'text', 'text', 'text']);
  model.position = model.offsetOf(array().getCell(0, 7)!.at(-1)!);
  model.mode = 'text';
  expect(new TextModeEditor().insert(model, '!')).toBe(true);
  expect(text(array(), 0)).toBe('Keep!');
  expect(leaveRowComment(model)).toBe(true);
  expect(model.parentCell).toEqual([0, 1]);
  expect(model.at(model.position).value).toBe('=');
  expect(enterRowComment(model)).toBe(true);
  expect(model.mode).toBe('text');
  const original = structuredClone(model.getState());
  expect(continueRowComment(model)).toBe(true);
  expect(
    array()
      .getCell(1, 1)!
      .slice(1)
      .map((a) => a.toJson())
  ).toEqual([{ type: 'mrel', value: '=' }]);
  expect(history.undo()).toBe(true);
  expect(model.getState()).toEqual(original);
  const fresh = setup(serialize([array()]));
  fresh.model.position = fresh.model.offsetOf(
    fresh.array().getCell(0, 7)!.at(-1)!
  );
  fresh.model.mode = 'text';
  expect(new TextModeEditor().insert(fresh.model, ' Ω')).toBe(true);
  expect(text(fresh.array(), 0)).toBe('Keep! Ω');
});

test('editing only a full-pair inline annotation retains the pending mathematical prefix deletion path', () => {
  const { model, array } = setup(
    '\\begin{alignedat}{4}a&=1&b&=2&c&=3&d&=4\\qquad\\text{Keep}\\end{alignedat}'
  );
  model.position = model.offsetOf(array().getCell(0, 7)!.at(-1)!);
  model.mode = 'text';
  expect(continueRowComment(model)).toBe(true);
  model.position = model.offsetOf(array().getCell(0, 7)!.at(-1)!);
  model.mode = 'text';
  expect(new TextModeEditor().insert(model, '!')).toBe(true);
  model.position = model.offsetOf(array().getCell(1, 7)![1]);
  model.mode = 'math';
  expect(backspaceAlignedRow(model)).toBe(true);
  expect(array().getCell(1, 7)).toHaveLength(1);
  expect(text(array(), 0)).toBe('Keep!');
});

test('inline annotation provenance does not authorize stale mathematical return content', () => {
  const { model, array } = setup(
    '\\begin{alignedat}{4}a&=1&b&=2&c&=3&d&=4\\qquad\\text{Keep}\\end{alignedat}'
  );
  model.position = model.offsetOf(array().getCell(0, 7)!.at(-1)!);
  model.mode = 'text';
  expect(continueRowComment(model)).toBe(true);
  const pending = structuredClone(array().generatedContinuation!);
  const previous = array().getCell(0, 7)!;
  const annotation = previous.slice(
    previous.findIndex((a) => a.type === 'spacing')
  );
  array().setCell(0, 7, [...parseLatex('=5'), ...annotation]);
  // Deliberately replay a stale native witness against valid changed math.
  array().generatedContinuation = pending;
  model.position = model.offsetOf(array().getCell(1, 7)![1]);
  model.mode = 'math';
  const before = structuredClone(model.getState());
  expect(backspaceAlignedRow(model)).toBe(false);
  expect(model.getState()).toEqual(before);
});

test('math-end continuation sharing an inline annotation stores and restores the actual mathematical return atom', () => {
  const { model, array } = setup(
    '\\begin{alignedat}{4}a&=1&b&=2&c&=3&d&=4\\qquad\\text{Keep}\\end{alignedat}'
  );
  const cell = array().getCell(0, 7)!,
    math = cell.find((a) => a.value === '4')!;
  model.position = model.offsetOf(math);
  expect(continueAlignedRow(model)).toBe(true);
  expect(array().generatedContinuation!.returnIndex).toBe(cell.indexOf(math));
  expect(backspaceAlignedRow(model)).toBe(true);
  expect(backspaceAlignedRow(model)).toBe(true);
  expect(model.position).toBe(model.offsetOf(math));
  expect(model.mode).toBe('math');
  expect(text(array(), 0)).toBe('Keep');
});

test('native inline return witnesses are bounded, scoped and optional for legacy history', () => {
  const { model, array } = setup(
    '\\begin{alignedat}{4}a&=1&b&=2&c&=3&d&=4\\qquad\\text{Keep}\\end{alignedat}'
  );
  model.position = model.offsetOf(array().getCell(0, 7)!.at(-1)!);
  model.mode = 'text';
  expect(continueRowComment(model)).toBe(true);
  const json = structuredClone(array().toJson());
  expect(json.generatedContinuation.returnMathCell).toBe('=4');
  expect((fromJson(json) as ArrayAtom).generatedContinuation).toEqual(
    array().generatedContinuation
  );
  for (const invalid of [false, 'A'.repeat(200001)]) {
    const bad = structuredClone(json);
    bad.generatedContinuation.returnMathCell = invalid;
    expect((fromJson(bad) as ArrayAtom).generatedContinuation).toBeUndefined();
  }
  const wrong = structuredClone(json);
  wrong.generatedContinuation.col = 5;
  expect((fromJson(wrong) as ArrayAtom).generatedContinuation).toBeUndefined();
  const legacy = structuredClone(json);
  delete legacy.generatedContinuation.returnMathCell;
  expect((fromJson(legacy) as ArrayAtom).generatedContinuation).toEqual(
    legacy.generatedContinuation
  );
});

test('inline comment return never skips unknown nonempty math to infer an earlier relation axis', () => {
  const { model, array } = setup(
    '\\begin{alignedat}{4}a&=1&b&=2&c&=3&g&h\\qquad\\text{Keep}\\end{alignedat}'
  );
  model.position = model.offsetOf(array().getCell(0, 7)!.at(-1)!);
  model.mode = 'text';
  expect(leaveRowComment(model)).toBe(true);
  expect(model.parentCell).toEqual([0, 7]);
  expect(model.at(model.position).value).toBe('h');
  expect(enterRowComment(model)).toBe(true);
  expect(model.mode).toBe('text');
  const before = structuredClone(model.getState());
  expect(continueRowComment(model)).toBe(false);
  expect(model.getState()).toEqual(before);
});

test('full-pair comment creation leaves mathematical text in its original native scope', () => {
  const { model, array } = setup(
    '\\begin{alignedat}{4}a&=1&b&=2&c&=3&d&=\\text{kg}+1\\end{alignedat}'
  );
  const actual = array().getCell(0, 7)!.slice(1);
  model.position = model.offsetOf(actual.at(-1)!);
  expect(enterRowComment(model)).toBe(true);
  expect(new TextModeEditor().insert(model, 'Literal $')).toBe(true);
  expect(
    array()
      .getCell(0, 7)!
      .slice(1, actual.length + 1)
  ).toEqual(actual);
  const source = serialize([array()]),
    fresh = setup(source);
  expect(text(fresh.array(), 0)).toBe('kgLiteral $');
  const inner = fresh
    .array()
    .getCell(0, 7)!
    .find((a) => a.mode === 'text' && a.value === 'k')!;
  fresh.model.position = fresh.model.offsetOf(inner);
  fresh.model.mode = 'text';
  expect(leaveRowComment(fresh.model)).toBe(false);
  expect(continueRowComment(fresh.model)).toBe(false);
});

for (const explicit of [false, true]) {
  for (const rejection of ['readonly', 'veto', 'stale', 'snapshot'] as const) {
    test(
      'full-pair comment command preserves source/selection and existing Redo on ' +
        rejection +
        '/' +
        explicit,
      () => {
        const { model, array, history } = setup(
          '\\begin{alignedat}{4}a&=1&b&=2&c&=3&d&=4\\end{alignedat}'
        );
        model.position = model.offsetOf(array().getCell(0, 7)!.at(-1)!);
        history.reset();
        history.snapshot();
        array().setCell(0, 0, parseLatex('u'));
        history.snapshot();
        expect(history.undo()).toBe(true);
        const before = structuredClone(model.getState()),
          undo = history.canUndo(),
          redo = history.canRedo();
        if (rejection === 'readonly')
          (model.mathfield as any).isSelectionEditable = false;
        if (rejection === 'veto')
          model.contentWillChange = jest.fn(() => false);
        if (rejection === 'stale') {
          model.contentWillChange = jest.fn(() => {
            model.position--;
            return true;
          });
        }
        if (rejection === 'snapshot') {
          (model.mathfield as any).snapshot = () => {
            throw Error('FULL_COMMENT_SNAPSHOT');
          };
        }
        const invoke = () =>
          explicit ? setRowComment(model, 'New') : enterRowComment(model);
        if (rejection === 'snapshot')
          expect(invoke).toThrow('FULL_COMMENT_SNAPSHOT');
        else expect(invoke()).toBe(false);
        const expected = structuredClone(before);
        if (rejection === 'stale')
          expected.selection = model.getState().selection;
        expect(model.getState()).toEqual(expected);
        expect(history.canUndo()).toBe(undo);
        expect(history.canRedo()).toBe(redo);
        if (explicit && rejection === 'veto') {
          expect(model.contentWillChange).toHaveBeenCalledWith({
            inputType: 'insertText',
            data: 'New',
          });
        }
      }
    );
  }
}

for (const explicit of [false, true]) {
  test(
    'adding an inline comment after a math-only continuation preserves its native return witness: ' +
      explicit,
    () => {
      const { model, array } = setup(
        '\\begin{alignedat}{4}a&=1&b&=2&c&=3&d&=4\\end{alignedat}'
      );
      model.position = model.offsetOf(array().getCell(0, 7)!.at(-1)!);
      expect(continueAlignedRow(model)).toBe(true);
      expect(array().generatedContinuation!.returnMathCell).toBeUndefined();
      model.position = model.offsetOf(array().getCell(0, 7)!.at(-1)!);
      model.mode = 'math';
      if (explicit) expect(setRowComment(model, 'Keep')).toBe(true);
      else {
        expect(enterRowComment(model)).toBe(true);
        expect(new TextModeEditor().insert(model, 'Keep')).toBe(true);
      }
      model.position = model.offsetOf(array().getCell(1, 7)![1]);
      model.mode = 'math';
      expect(backspaceAlignedRow(model)).toBe(true);
      expect(text(array(), 0)).toBe('Keep');
    }
  );
}

test('maximum native math witness remains provenance and never becomes exported content', () => {
  const { model, array } = setup(
    '\\begin{alignedat}{4}a&=1&b&=2&c&=3&d&=4\\qquad\\text{Keep}\\end{alignedat}'
  );
  model.position = model.offsetOf(array().getCell(0, 7)!.at(-1)!);
  model.mode = 'text';
  expect(continueRowComment(model)).toBe(true);
  const state = structuredClone(model.getState());
  const native = state.content.body.find((a: any) => a.type === 'array');
  native.generatedContinuation.returnMathCell = 'A'.repeat(200000);
  model.setState(state);
  expect(array().generatedContinuation!.returnMathCell!.length).toBe(200000);
  expect(model.getValue()).toContain('=4\\qquad\\text{Keep}');
  expect(model.getValue()).not.toContain('AAAA');
  const before = structuredClone(model.getState());
  expect(backspaceAlignedRow(model)).toBe(false);
  expect(model.getState()).toEqual(before);
});

function rawCommentSetup(source: string) {
  const state = setup();
  state.model.mathfield.options.experimentalRowContinuation = true;
  state.model.root.body = parseLatex(source);
  state.model.position = state.model.offsetOf(state.model.root.body!.at(-1)!);
  state.history.reset();
  state.history.snapshot();
  return state;
}

test.each([
  '',
  'q+1',
  'x=1',
  '\\frac{1}{2}',
  '\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}',
])(
  'initial root comment uses actual trailing text without creating mathematical alignment cells: %s',
  (source) => {
    const { model, history } = rawCommentSetup(source);
    const original = model.root.body!.slice(1),
      before = structuredClone(model.getState());
    expect(enterRowComment(model)).toBe(true);
    expect(model.root.body!.slice(1, original.length + 1)).toEqual(original);
    expect(model.root.body!.length).toBe(original.length + 3);
    expect(model.root.body!.at(-2)!.command).toBe('\\qquad');
    expect(model.root.body!.at(-1)!.toJson()).toMatchObject({
      type: 'text',
      mode: 'text',
      value: '',
    });
    expect(model.mode).toBe('text');
    const comment = structuredClone(model.getState());
    expect(removeEmptyRowComment(model)).toBe(true);
    expect(model.getState()).toEqual(before);
    expect(history.undo()).toBe(true);
    expect(model.getState()).toEqual(comment);
    expect(history.redo()).toBe(true);
    expect(model.getState()).toEqual(before);
  }
);

test.each(['q+1', 'x=1', 'x=1\\iff y=2'])(
  'initial comment Enter preserves its whole text on the original native row and the inferred hierarchy: %s',
  (source) => {
    const { model, history } = rawCommentSetup(source);
    const original = model.root.body!.slice(1);
    expect(setRowComment(model, 'Keep $ & Ω')).toBe(true);
    const before = structuredClone(model.getState());
    const actualText = model.root.body!.filter((a) => a.mode === 'text');
    expect(continueRowComment(model)).toBe(true);
    const board = model.root.body![1] as ArrayAtom;
    if (source === 'q+1') {
      expect(board.environmentName).toBe('gathered');
      expect(board.colCount).toBe(1);
      expect(board.getCell(0, 0)!.slice(1, original.length + 1)).toEqual(
        original
      );
      expect(board.getCell(1, 0)!).toHaveLength(1);
    } else {
      expect(board.environmentName).toBe('alignedat');
      expect(board.colCount).toBe(4);
      expect(board.getCell(1, 1)![1].toJson()).toEqual(
        (original.find((a) => a.command === '\\iff') ??
          original.find((a) => a.value === '='))!.toJson()
      );
      expect(board.getCell(0, 3)!.filter((a) => a.mode === 'text')).toEqual(
        actualText
      );
    }
    expect(serialize(model.root.body!)).toContain('Keep');
    expect(history.undo()).toBe(true);
    expect(model.getState()).toEqual(before);
    expect(history.redo()).toBe(true);
  }
);

test.each(['q+1', 'x=12'])(
  'raw mathematical split keeps its comment on the original row and actual Backspace joins its suffix: %s',
  (source) => {
    const { model, history } = rawCommentSetup(source);
    expect(setRowComment(model, 'Keep')).toBe(true);
    expect(leaveRowComment(model)).toBe(true);
    const body = model.root.body!;
    const boundary = body.find(
      (a) => a.value === (source === 'q+1' ? '+' : '=')
    )!;
    model.position = model.offsetOf(boundary);
    const before = structuredClone(model.getState());
    expect(splitAlignedRow(model)).toBe(true);
    const board = model.root.body![1] as ArrayAtom;
    if (source === 'q+1') {
      expect(board.environmentName).toBe('gathered');
      expect(
        board
          .getCell(0, 0)!
          .filter((a) => a.mode === 'text')
          .map((a) => a.value)
          .join('')
      ).toBe('Keep');
      expect(backspaceAlignedRow(model)).toBe(true);
    } else {
      expect(board.environmentName).toBe('alignedat');
      expect(
        board
          .getCell(0, 3)!
          .filter((a) => a.mode === 'text')
          .map((a) => a.value)
          .join('')
      ).toBe('Keep');
      expect(backspaceAlignedRow(model)).toBe(false); // Written suffix is native deletion first.
      const prefix = board.getCell(1, 1)![1];
      model.position = model.offsetOf(board.getCell(1, 1)![0]);
      board.removeChild(prefix);
      history.snapshot();
      expect(backspaceAlignedRow(model)).toBe(true);
      expect(
        board
          .getCell(0, 3)!
          .filter((a) => a.mode === 'text')
          .map((a) => a.value)
          .join('')
      ).toBe('Keep');
    }
    expect(serialize(model.root.body!)).toContain('Keep');
    const joined = structuredClone(model.getState());
    expect(history.undo()).toBe(true);
    expect(history.redo()).toBe(true);
    expect(model.getState()).toEqual(joined);
    // Both splits preserve all mathematical characters; native source is still authoritative.
    expect(serialize(model.root.body!)).toContain(
      source === 'q+1' ? 'q+1' : '=12'
    );
    expect(before.mode).toBe('math');
  }
);

test.each(['q+1', '\\qquad\\text{Keep}', 'q+1\\qquad\\text{Keep}'])(
  'absolute root-stack start Backspace is a no-op preserving math, annotation, selection and history: %s',
  (source) => {
    const { model, history } = setup(
      '\\begin{gathered}' + source + '\\\\r+2\\end{gathered}'
    );
    const board = model.root.body![1] as ArrayAtom;
    model.position = model.offsetOf(board.getCell(0, 0)![0]);
    const before = structuredClone(model.getState()),
      undo = history.canUndo(),
      redo = history.canRedo();
    expect(canBackspaceAlignedRow(model)).toBe(true);
    expect(backspaceAlignedRow(model)).toBe(false);
    expect(model.getState()).toEqual(before);
    expect(history.canUndo()).toBe(undo);
    expect(history.canRedo()).toBe(redo);
  }
);

test('an initial logical comment never occupies its deeper mathematical relation axis', () => {
  const { model } = rawCommentSetup('x=1\\iff y=2');
  const rightEqual = model.root.body!.filter((a) => a.value === '=')[1];
  expect(setRowComment(model, 'Keep')).toBe(true);
  const text = model.root.body!.filter((a) => a.mode === 'text');
  expect(continueRowComment(model)).toBe(true);
  const a = model.root.body![1] as ArrayAtom;
  expect(a.colCount).toBe(4);
  expect(a.getCell(0, 1)).toContain(rightEqual);
  expect(moveAlignedContinuation(model, 'deeper')).toBe(true);
  expect(a.colCount).toBe(6);
  expect(a.getCell(0, 3)![1]).toBe(rightEqual);
  expect(a.getCell(1, 3)![1].value).toBe('=');
  expect(a.getCell(0, 5)!.filter((a) => a.mode === 'text')).toEqual(text);
  expect(model.at(model.position)).toBe(a.getCell(1, 3)![1]);
});

test.each(['\n', '\u2028', '\u2029'])(
  'raw public comments reject literal line boundaries before mutation: %j',
  (boundary) => {
    const { model, history } = rawCommentSetup('x=1');
    const before = structuredClone(model.getState());
    expect(setRowComment(model, 'A' + boundary + 'B')).toBe(false);
    expect(model.getState()).toEqual(before);
    expect(history.canUndo()).toBe(false);
    expect(model.contentWillChange).not.toHaveBeenCalled();
  }
);

test('raw literal input bounds, source roundtrip and an existing Redo survive rejected replacement', () => {
  const { model, history } = rawCommentSetup('x=1');
  expect(enterRowComment(model)).toBe(true);
  expect(isInRowComment(model)).toBe(true);
  expect(new TextModeEditor().insert(model, 'a'.repeat(4096), {})).toBe(true);
  model.mathfield.snapshot();
  expect(canInsertRowCommentText(model, '!')).toBe(false);
  expect(setRowComment(model, 'Short $ & Ω')).toBe(true);
  expect(history.undo()).toBe(true);
  const before = structuredClone(model.getState());
  expect(history.canRedo()).toBe(true);
  model.contentWillChange = jest.fn(() => false);
  expect(setRowComment(model, 'Rejected')).toBe(false);
  expect(model.getState()).toEqual(before);
  expect(history.canRedo()).toBe(true);
  const fresh = new Atom({ type: 'root', mode: 'math' });
  fresh.body = parseLatex(serialize(model.root.body!));
  expect(
    fresh
      .body!.filter((a) => a.mode === 'text')
      .map((a) => a.value)
      .join('')
  ).toBe('a'.repeat(4096));
});

test('raw comment callbacks cannot overwrite a changed native root', () => {
  const { model, history } = rawCommentSetup('x=1');
  model.contentWillChange = jest.fn(() => {
    model.root.addChildrenAfter(parseLatex('+2'), model.root.body!.at(-1)!);
    return true;
  });
  expect(setRowComment(model, 'Rejected')).toBe(false);
  expect(serialize(model.root.body!)).toBe('x=1+2');
  expect(history.canUndo()).toBe(false);
});

test('last empty mathematical alignment boundary hoists its actual math and annotation instead of trapping Backspace', () => {
  const { model, history } = setup(
    '\\begin{alignedat}{2}x&&&\\qquad\\text{Keep}\\end{alignedat}'
  );
  const array = model.root.body![1] as ArrayAtom;
  const x = array.getCell(0, 0)![1],
    text = array.getCell(0, 3)!.slice(1);
  model.position = model.offsetOf(array.getCell(0, 1)![0]);
  history.reset();
  history.snapshot();
  const before = structuredClone(model.getState());
  expect(backspaceAlignedRow(model)).toBe(true);
  expect(model.root.body!.slice(1)).toEqual([x, ...text]);
  expect(model.root.body![1]).toBe(x);
  expect(model.at(model.position)).toBe(x);
  const after = structuredClone(model.getState());
  expect(history.undo()).toBe(true);
  expect(model.getState()).toEqual(before);
  expect(history.redo()).toBe(true);
  expect(model.getState()).toEqual(after);
});

for (const direction of ['backward', 'forward', 'selection'] as const) {
  test(
    'literal last-character deletion owns one native transaction: ' + direction,
    () => {
      const { model, history } = rawCommentSetup('x=1\\qquad\\text{Q}');
      const field = model.mathfield as any;
      field.isSelectionEditable = true;
      model.announce = jest.fn();
      const q = model.root.body!.at(-2)!,
        last = model.root.body!.at(-1)!;
      if (direction === 'selection')
        model.setSelection(model.offsetOf(last), model.offsetOf(q));
      else model.position = model.offsetOf(direction === 'forward' ? q : last);
      model.mode = 'text';
      const before = structuredClone(model.getState());
      const remove = direction === 'forward' ? deleteForward : deleteBackward;
      expect(remove(model)).toBe(true);
      expect(model.root.body!.at(-1)!.toJson()).toMatchObject({
        type: 'text',
        mode: 'text',
        value: '',
      });
      expect(model.mode).toBe('text');
      const empty = structuredClone(model.getState());
      expect(history.undo()).toBe(true);
      expect(model.getState()).toEqual(before);
      expect(history.redo()).toBe(true);
      expect(model.getState()).toEqual(empty);
      expect(removeEmptyRowComment(model)).toBe(true);
      expect(model.getValue()).toBe('x=1');
    }
  );
  for (const rejection of ['readonly', 'veto', 'stale'] as const) {
    test(
      'literal deletion preserves existing Redo on ' +
        direction +
        '/' +
        rejection,
      () => {
        const { model, history } = rawCommentSetup('x=1');
        const field = model.mathfield as any;
        field.isSelectionEditable = true;
        model.announce = jest.fn();
        expect(setRowComment(model, 'Q')).toBe(true);
        expect(setRowComment(model, 'R')).toBe(true);
        expect(history.undo()).toBe(true);
        const q = model.root.body!.at(-2)!,
          last = model.root.body!.at(-1)!;
        if (direction === 'selection')
          model.setSelection(model.offsetOf(last), model.offsetOf(q));
        else
          model.position = model.offsetOf(direction === 'forward' ? q : last);
        model.mode = 'text';
        const before = structuredClone(model.getState()),
          undo = history.canUndo(),
          redo = history.canRedo();
        let hostState: typeof before | undefined;
        if (rejection === 'readonly') field.isSelectionEditable = false;
        if (rejection === 'veto')
          model.contentWillChange = jest.fn(() => false);
        if (rejection === 'stale') {
          model.contentWillChange = jest.fn(() => {
            model.position = 0;
            hostState = structuredClone(model.getState());
            return true;
          });
        }
        expect(
          (direction === 'forward' ? deleteForward : deleteBackward)(model)
        ).toBe(false);
        expect(model.getState()).toEqual(hostState ?? before);
        expect(history.canUndo()).toBe(undo);
        expect(history.canRedo()).toBe(redo);
        expect(redo).toBe(true);
      }
    );
  }
}

test.each([
  'x=1\\qquad\\text{Q}',
  '\\begin{gathered}x=1\\qquad\\text{Q}\\end{gathered}',
  '\\begin{alignedat}{2}x&=1&&\\qquad\\text{Q}\\end{alignedat}',
])(
  'literal start boundary remains inside comment guards and preserves whole comment on Enter: %s',
  (source) => {
    const { model } = rawCommentSetup(source);
    const text = model.root.children.find(
      (a) => a.mode === 'text' && a.value === 'Q'
    )!;
    model.position = model.offsetOf(text.leftSibling);
    model.mode = 'text';
    expect(isInRowComment(model)).toBe(true);
    expect(canInsertRowCommentText(model, ' & ')).toBe(true);
    expect(canInsertRowCommentText(model, '\u2028')).toBe(false);
    const original = structuredClone(model.root.toJson());
    expect(new TextModeEditor().insert(model, '\u2028')).toBe(false);
    expect(model.root.toJson()).toEqual(original);
    expect(continueRowComment(model)).toBe(true);
    expect(model.getValue()).toContain('\\text{Q}');
    expect(model.mode).toBe('math');
  }
);

test('raw annotation entry never wraps an existing outer alignedat scope', () => {
  const { model, history } = rawCommentSetup(
    '\\begin{alignedat}{1}x&=1\\\\&=\\end{alignedat}'
  );
  model.position = model.lastOffset;
  const before = structuredClone(model.getState()),
    undo = history.canUndo(),
    redo = history.canRedo();
  expect(enterRowComment(model)).toBe(false);
  expect(setRowComment(model, 'Outer')).toBe(false);
  expect(model.getState()).toEqual(before);
  expect(history.canUndo()).toBe(undo);
  expect(history.canRedo()).toBe(redo);
});

test('raw comment creation requires the adopted native keyboard option; math-only fields remain unchanged', () => {
  const { model, history } = rawCommentSetup('x+1');
  model.mathfield.options.experimentalRowContinuation = false;
  const before = structuredClone(model.getState()),
    undo = history.canUndo(),
    redo = history.canRedo();
  expect(enterRowComment(model)).toBe(false);
  expect(setRowComment(model, 'Unsafe')).toBe(false);
  expect(model.getState()).toEqual(before);
  expect(history.canUndo()).toBe(undo);
  expect(history.canRedo()).toBe(redo);
});
