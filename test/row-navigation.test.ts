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

import {
  convertToCases,
  canConvertToCases,
} from '../src/editor-model/selection-to-system';
import { UndoManager } from '../src/editor/undo';

import { Atom } from '../src/core/atom-class';
import { parseLatex } from '../src/core/parser';
import { ArrayAtom } from '../src/atoms/array';
import { getDefault } from '../src/editor-mathfield/options';
import { _Model } from '../src/editor-model/model-private';
import {
  currentRow,
  adjacentStep,
  extendSelectedRows,
  rowEdge,
  selectRow,
  selectedRows,
  verticalTargets,
} from '../src/editor-model/row-navigation';
import '../src/public/mathlive-ssr';

function setup(
  source = String.raw`\begin{alignedat}{3}a&\iff b&c&=d&&\text{Note}\\&&&<e&&\\f&\iff g&&&&\text{End}\end{alignedat}`
) {
  const root = new Atom({ type: 'root', mode: 'math' });
  root.body = parseLatex(source);
  const field: any = {
    dirty: true,
    options: getDefault(),
    hasEditablePrompts: false,
  };
  const model = new _Model(field, 'math', root);
  field.model = model;
  model.selectionDidChange = jest.fn();
  const array = root.body![1] as ArrayAtom;
  const offset = (row: number, col: number, index: number) =>
    model.offsetOf(array.getCell(row, col)![index]);
  model.position = offset(0, 0, 0);
  return { field, model, array, offset };
}

test('row editing defaults to automatic mode and the opt-out retains field endpoints', () => {
  const { field, model, offset } = setup();
  expect(field.options.experimentalRowContinuation).toBe('auto');
  model.position = offset(1, 3, 1);
  expect(rowEdge(model, 'start')).toBe(offset(1, 3, 0));
  expect(rowEdge(model, 'end')).toBe(offset(1, 3, 2));
  field.options.experimentalRowContinuation = false;
  expect(currentRow(model)).toBeUndefined();
  expect(rowEdge(model, 'start')).toBe(0);
  expect(rowEdge(model, 'end')).toBe(model.lastOffset);
  expect(selectRow(model)).toBe(false);
});

test('End excludes the comment, Select Row covers it, and aligned extension retains direction', () => {
  const { model, array, offset } = setup();
  const before = model.root.toJson();
  expect(rowEdge(model, 'end')).toBe(offset(0, 3, 2));
  expect(selectRow(model)).toBe(true);
  expect(model.position).toBe(model.offsetOf(array.getCell(0, 5)!.at(-1)!));
  expect(selectedRows(model)).toMatchObject({ first: 0, last: 0 });
  expect(extendSelectedRows(model, 1)).toBe(true);
  expect(selectedRows(model)).toMatchObject({ first: 0, last: 1 });
  expect(model.selection.direction).toBe('forward');
  model.position = offset(2, 1, 1);
  expect(selectRow(model)).toBe(true);
  expect(extendSelectedRows(model, -1)).toBe(true);
  expect(selectedRows(model)).toMatchObject({ first: 1, last: 2 });
  expect(model.selection.direction).toBe('backward');
  expect(model.root.toJson()).toEqual(before);
});

test('vertical navigation keeps an occupied axis and searches math when that axis is absent', () => {
  const { model, array, offset } = setup();
  model.position = offset(1, 3, 1);
  expect(verticalTargets(model, array, 0, 3)).toBe(array.getCell(0, 3));
  const targets = verticalTargets(model, array, 2, 3);
  expect(targets).toContain(array.getCell(2, 1)![1]);
  expect(targets).not.toContain(array.getCell(2, 5)![1]);
});

test('nested matrix navigation and partial selections stay native', () => {
  const { model, array, offset } = setup(
    String.raw`\begin{alignedat}{1}a&=\begin{pmatrix}1&2\\3&4\end{pmatrix}\end{alignedat}`
  );
  model.setSelection(offset(0, 0, 1), offset(0, 1, 1));
  expect(selectedRows(model)).toBeUndefined();
  const matrix = array.getCell(0, 1)![2] as ArrayAtom;
  model.position = model.offsetOf(matrix.getCell(0, 1)![1]);
  expect(currentRow(model)).toBeUndefined();
  expect(selectRow(model)).toBe(false);
});

function systemSetup() {
  const result = setup(
    String.raw`\begin{alignedat}{1}x&=1\\y&=2\\z&=3\end{alignedat}`
  );
  const { model, field } = result;
  const history = new UndoManager(model);
  history.startRecording();
  field.runStructuralTransaction = (edit: () => void) =>
    history.runStructuralTransaction(edit, () => history.snapshot());
  model.contentWillChange = jest.fn(() => true);
  model.contentDidChange = jest.fn();
  selectRow(model);
  extendSelectedRows(model, 1);
  history.snapshot();
  return { ...result, history };
}

test('grouping selected equations keeps native atoms, untouched siblings and reversible history', () => {
  const { array, model, history } = systemSetup();
  const before = model.getState();
  const x = array.getCell(0, 0)![1];
  const z = array.getCell(2, 0)![1];
  expect(convertToCases(model)).toBe(true);
  expect(array.rowCount).toBe(2);
  expect(array.getCell(1, 0)![1]).toBe(z);
  const system = array.getCell(0, 0)![1] as ArrayAtom;
  expect(system.environmentName).toBe('cases');
  expect(system.getCell(0, 0)![1]).toBe(x);
  expect(x.parent).toBe(system);
  expect(model.at(model.position)).toBe(system);
  const after = model.getState();
  history.undo();
  expect(model.getState()).toEqual(before);
  history.redo();
  expect(model.getState()).toEqual(after);
});

test('a whole group becomes a native system without extra layout', () => {
  const { model } = systemSetup();
  extendSelectedRows(model, 1);
  expect(convertToCases(model)).toBe(true);
  expect((model.root.body![1] as ArrayAtom).environmentName).toBe('cases');
  expect(Atom.serialize(model.root.body!, {})).toBe(
    String.raw`\begin{cases}x=1\\ y=2\\ z=3\end{cases}`
  );
});

test('veto, partial rows and annotations do not lose authored contents', () => {
  const { model, offset } = systemSetup();
  const before = model.getState();
  model.contentWillChange = jest.fn(() => false);
  expect(convertToCases(model)).toBe(false);
  expect(model.getState()).toEqual(before);
  model.setSelection(offset(0, 0, 1), offset(1, 1, 1));
  expect(canConvertToCases(model)).toBe(false);
  const annotated = setup().model;
  selectRow(annotated);
  extendSelectedRows(annotated, 1);
  expect(canConvertToCases(annotated)).toBe(false);
});

test('changing selection in beforeinput abandons a stale conversion', () => {
  const { model, offset } = systemSetup();
  const before = model.root.toJson();
  const target = offset(2, 1, 2);
  model.contentWillChange = jest.fn(() => {
    model.position = target;
    return true;
  });
  expect(convertToCases(model)).toBe(false);
  expect(model.position).toBe(target);
  expect(model.root.toJson()).toEqual(before);
  expect(model.contentDidChange).not.toHaveBeenCalled();
});

test('failed system history snapshot restores all rows and selection', () => {
  const { model, history } = systemSetup();
  const before = structuredClone(model.getState());
  // setState calls contentDidChange internally while notifications are silent.
  const notify = jest.fn();
  model.contentDidChange = () => {
    if (!model.silenceNotifications) notify();
  };
  jest.spyOn(history, 'snapshot').mockImplementationOnce(() => {
    throw Error('EXPECTED_SNAPSHOT_FAILURE');
  });
  expect(() => convertToCases(model)).toThrow('EXPECTED_SNAPSHOT_FAILURE');
  expect(model.getState()).toEqual(before);
  expect(history.canRedo()).toBe(false);
  expect(notify).not.toHaveBeenCalled();
});

test.each([
  [
    String.raw`\begin{pmatrix}1&2&3\end{pmatrix}`,
    String.raw`\begin{bmatrix}4&5\\6&7\end{bmatrix}`,
    2,
    1,
  ],
  [
    String.raw`\begin{cases}x=1\\y=2\end{cases}`,
    String.raw`\begin{cases}x=3\\y=4\end{cases}`,
    0,
    0,
  ],
  [
    String.raw`\left(\begin{array}{r|r}1&2\\\hline3&4\end{array}\right)`,
    String.raw`\begin{pmatrix}5&6\end{pmatrix}`,
    1,
    1,
  ],
] as const)(
  'adjacent grids keep the nearest available column from %s to %s',
  (from, to, sourceCol, targetCol) => {
    const { model, array } = setup(
      String.raw`\begin{gathered}${from}\\\begin{alignedat}{2}&\iff&${to}&\\&\iff&${to}&\end{alignedat}\end{gathered}`
    );
    const first = array.getCell(0, 0)![1];
    const source = (
      first.type === 'leftright' ? first.body![1] : first
    ) as ArrayAtom;
    const group = array.getCell(1, 0)![1] as ArrayAtom;
    const target = group.getCell(0, 2)![1] as ArrayAtom;
    model.position = model.offsetOf(
      source.getCell(source.rowCount - 1, sourceCol)![1]
    );
    expect(
      adjacentStep(model, 1)?.[1] === target.getCell(0, targetCol)![1]
    ).toBe(true);
    model.position = model.offsetOf(target.getCell(0, targetCol)![1]);
    expect(
      adjacentStep(model, -1)?.[1] ===
        source.getCell(source.rowCount - 1, targetCol)![1]
    ).toBe(true);
  }
);

test('extend the Home to Shift+End math span across annotated and sparse rows', () => {
  const { model, offset } = setup();
  for (const row of [0, 1]) {
    model.position = offset(row, 3, 1);
    model.setSelection(rowEdge(model, 'start'), rowEdge(model, 'end'));
    expect(extendSelectedRows(model, 1)).toBe(true);
    expect(selectedRows(model)).toMatchObject({ first: row, last: row + 1 });
  }
});
