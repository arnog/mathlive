jest.mock('../src/public/mathfield-element', () => ({ MathfieldElement: {} }));
jest.mock('../src/editor/commands', () => ({ register: jest.fn() }));
jest.mock('../src/virtual-keyboard/global', () => ({}));
jest.mock('../src/editor-mathfield/render', () => ({
  requestUpdate: jest.fn(),
}));

import { Atom } from '../src/core/atom-class';
import { parseLatex } from '../src/core/parser';
import { getDefaultContext } from '../src/core/context-utils';
import { ArrayAtom } from '../src/atoms/array';
import { _Model } from '../src/editor-model/model-private';
import { UndoManager } from '../src/editor/undo';
import { ModeEditor } from '../src/editor-mathfield/mode-editor';
import { MathModeEditor } from '../src/editor-mathfield/mode-editor-math';
import { TextModeEditor } from '../src/editor-mathfield/mode-editor-text';
import { selectRow } from '../src/editor-model/row-navigation';
import {
  continueRowComment,
  enterRowComment,
  isInRowComment,
  toggleRowComment,
  removeEmptyRowComment,
  splitAlignedRow,
  canEnterRowComment,
  setRowComment,
} from '../src/editor-model/array';

function setup(latex = '') {
  const root = new Atom({ type: 'root', mode: 'math' });
  root.body = parseLatex(latex);
  const field: any = {
    dirty: true,
    hasEditablePrompts: false,
    context: getDefaultContext(),
    options: {
      defaultMode: 'math',
      experimentalRowContinuation: true,
      onExport: (_: unknown, value: string) => value,
    },
    isSelectionEditable: true,
    contentEditable: true,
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
  history.snapshot();
  const board = () => model.root.body![1] as ArrayAtom;
  return { model, history, board };
}

test.each([
  'x=1',
  '\\begin{alignedat}{1}x&=1\\end{alignedat}',
  '\\begin{gathered}x=1\\end{gathered}',
])(
  'native mode switch supports mixed comments with continuation and exact undo on %s',
  (source) => {
    const { model, history, board } = setup(source);
    model.position = model.offsetOf(model.atoms.find((a) => a.value === '1')!);
    expect(enterRowComment(model)).toBe(true);
    expect(new TextModeEditor().insert(model, 'Use ')).toBe(true);
    model.mode = 'math';
    expect(new MathModeEditor().insert(model, 'a<b', { format: 'latex' })).toBe(
      true
    );
    expect(isInRowComment(model)).toBe(true);
    model.mode = 'text';
    expect(removeEmptyRowComment(model)).toBe(false);
    expect(new TextModeEditor().insert(model, ' here')).toBe(true);
    const fresh = setup(model.getValue());
    fresh.model.position = fresh.model.offsetOf(
      fresh.model.atoms.find((a) => a.value === 'b')!
    );
    expect(isInRowComment(fresh.model)).toBe(true);
    model.mode = 'math';
    model.position = model.offsetOf(model.atoms.find((a) => a.value === 'b')!);
    history.reset();
    history.snapshot();
    const before = structuredClone(model.getState());
    expect(continueRowComment(model)).toBe(true);
    expect(board().rowCount).toBe(2);
    expect(board().getCell(1, 1)?.[1]?.value ?? '').toBe(
      source.includes('gathered') ? '' : '='
    );
    expect(model.getValue()).toContain('here');
    const after = structuredClone(model.getState());
    expect(history.undo()).toBe(true);
    expect(model.getState()).toEqual(before);
    expect(history.redo()).toBe(true);
    expect(model.getState()).toEqual(after);
  }
);

test('split keeps all native inline math in its original comment, literal commands cannot erase it', () => {
  const { model, board } = setup(
    '\\begin{alignedat}{2}a&=b+c&&\\qquad\\text{Use }x^2\\end{alignedat}'
  );
  model.position = model.offsetOf(board().getCell(0, 1)![2]);
  expect(setRowComment(model, 'Replace')).toBe(false);
  const before = Atom.serialize(board().getCell(0, 3)!, {});
  expect(splitAlignedRow(model)).toBe(true);
  expect(Atom.serialize(board().getCell(0, 3)!, {})).toBe(before);
  expect(board().getCell(1, 3)).toHaveLength(1);
});

test.each(['x+1=2', '\\begin{alignedat}{1}x+1&=2\\end{alignedat}'])(
  'explicit toggle returns to the exact mid-row atom for %s',
  (source) => {
    const { model } = setup(source);
    const cursor = model.atoms.find((a) => a.value === 'x')!;
    model.position = model.offsetOf(cursor);
    expect(canEnterRowComment(model)).toBe(false);
    expect(toggleRowComment(model)).toBe(true);
    expect(new TextModeEditor().insert(model, 'Note')).toBe(true);
    expect(toggleRowComment(model)).toBe(true);
    expect(model.at(model.position)).toBe(cursor);
  }
);

test.each(['x=', '\\begin{alignedat}{1}x&=\\end{alignedat}'])(
  'Tab defers on an authored incomplete operand for %s',
  (source) => {
    const { model } = setup(source);
    model.position = model.offsetOf(model.atoms.find((a) => a.value === '=')!);
    expect(canEnterRowComment(model)).toBe(false);
  }
);

test('plain equations pasted into empty math retain native rows in one undo unit', () => {
  const { model, board, history } = setup();
  const before = structuredClone(model.getState());
  expect(
    new MathModeEditor().onPaste(model.mathfield, 'x^2 = 16\r\nx = 4')
  ).toBe(true);
  expect(board().environmentName).toBe('alignedat');
  expect(board().rowCount).toBe(2);
  expect(board().getCell(1, 1)![1].value).toBe('=');
  expect(model.parentCell).toEqual([1, 1]);
  expect(history.undo()).toBe(true);
  expect(model.getState()).toEqual(before);
  expect(history.redo()).toBe(true);
  expect(board().rowCount).toBe(2);
});

test('copy and paste one full row includes authored columns and comments in a new empty field', () => {
  const source = setup(
    '\\begin{alignedat}{2}x&=1&&\\qquad\\text{First}\\\\y&=2&&\\qquad\\text{Second}\\end{alignedat}'
  );
  source.model.position = source.model.offsetOf(
    source.board().getCell(1, 1)![1]
  );
  expect(selectRow(source.model)).toBe(true);
  const data = new Map<string, string>();
  const transfer = {
    setData: (k: string, v: string) => data.set(k, v),
    getData: (k: string) => data.get(k) ?? '',
  } as DataTransfer;
  const old = globalThis.window;
  try {
    Object.defineProperty(globalThis, 'window', {
      value: {},
      configurable: true,
    });
    ModeEditor.onCopy(source.model.mathfield, {
      clipboardData: transfer,
      preventDefault: jest.fn(),
    } as unknown as ClipboardEvent);
  } finally {
    if (old) {
      Object.defineProperty(globalThis, 'window', {
        value: old,
        configurable: true,
      });
    } else Reflect.deleteProperty(globalThis, 'window');
  }
  expect(data.get('application/x-latex')).toContain('\\begin{alignedat}{2}');
  expect(data.get('application/x-latex')).not.toContain('First');
  const target = setup();
  expect(new MathModeEditor().onPaste(target.model.mathfield, transfer)).toBe(
    true
  );
  expect(target.board().rowCount).toBe(1);
  expect(target.board().colCount).toBe(4);
  expect(target.model.getValue()).toContain('Second');
  expect(source.board().rowCount).toBe(2);
});

test.each(['veto', 'stale', 'disabled', 'incomplete'])(
  'plain multiline paste does not construct an alignedat on %s',
  (condition) => {
    const { model, history } = setup();
    if (condition === 'disabled')
      model.mathfield.options.experimentalRowContinuation = false;
    if (condition === 'veto') model.contentWillChange = jest.fn(() => false);
    if (condition === 'stale') {
      model.contentWillChange = jest.fn(() => {
        model.root.body = parseLatex('q');
        return true;
      });
    }
    const input = condition === 'incomplete' ? 'x=1\ny=' : 'x=1\ny=2';
    const result = new MathModeEditor().onPaste(model.mathfield, input);
    expect(model.atoms.some((a) => a instanceof ArrayAtom)).toBe(false);
    if (condition === 'stale' || condition === 'veto') {
      expect(result).toBe(false);
      expect(model.getValue()).toBe(condition === 'stale' ? 'q' : '');
      expect(history.canUndo()).toBe(false);
    }
  }
);

test('comment shortcut veto retains original mid-row position and history', () => {
  const { model, history } = setup('x+1=2');
  model.position = model.offsetOf(model.atoms.find((a) => a.value === 'x')!);
  const before = structuredClone(model.getState());
  model.contentWillChange = jest.fn(() => false);
  expect(toggleRowComment(model)).toBe(false);
  expect(model.getState()).toEqual(before);
  expect(history.canUndo()).toBe(false);
});

test.each(['x=1', String.raw`\begin{alignedat}{1}x&=1\end{alignedat}`])(
  'Tab in the middle of %s does not create an annotation',
  (source) => {
    const { model } = setup(source);
    model.position = model.offsetOf(model.atoms.find((a) => a.value === '=')!);
    expect(canEnterRowComment(model)).toBe(false);
    expect(toggleRowComment(model)).toBe(true);
  }
);

test('rich cross-cell paste inserts without erasing unselected math', () => {
  const { model, board, history } = setup(
    String.raw`\begin{alignedat}{1}x&=1\end{alignedat}`
  );
  model.position = model.offsetOf(board().getCell(0, 0)![1]);
  const data = JSON.stringify(
    [...parseLatex('b'), board().getCell(0, 1)![0], ...parseLatex('=')].map(
      (atom) => atom.toJson()
    )
  );
  expect(
    new MathModeEditor().onPaste(model.mathfield, {
      getData: () => data,
    } as unknown as DataTransfer)
  ).toBe(true);
  expect(Atom.serialize(board().getCell(0, 1)!, {})).toBe('==1');
  expect(history.undo()).toBe(true);
  expect(Atom.serialize(board().getCell(0, 1)!, {})).toBe('=1');
});

test.each(['plain', 'rich'])(
  '%s paste respects a mode veto and records the accepted mode once',
  (format) => {
    const text = String.raw`\text{units}`;
    const data =
      format === 'plain'
        ? text
        : ({
            getData: () =>
              JSON.stringify(parseLatex(text).map((a) => a.toJson())),
          } as unknown as DataTransfer);
    for (const action of ['accept', 'veto', 'move']) {
      const expected = action === 'accept' ? 'text' : 'math';
      const { model, history } = setup('x');
      model.mathfield.options.experimentalRowContinuation = false;
      model.position = 1;
      const host = new EventTarget();
      Object.defineProperty(model.mathfield, 'host', { value: host });
      const modes: string[] = [];
      host.addEventListener('mode-change', (event) => {
        modes.push(model.mode);
        if (action === 'veto') event.preventDefault();
        if (action === 'move') model.position = 0;
      });
      expect(new MathModeEditor().onPaste(model.mathfield, data)).toBe(true);
      expect(model.contentWillChange).toHaveBeenCalledTimes(1);
      expect(model.getValue()).toBe(String.raw`x\text{units}`);
      expect(modes).toEqual(['text']);
      expect(model.mode).toBe(expected);
      if (action === 'move') expect(model.position).toBe(0);
      expect(history.undo()).toBe(true);
      expect(model.getValue()).toBe('x');
      expect(model.mode).toBe('math');
      expect(history.redo()).toBe(true);
      expect(model.mode).toBe(expected);
      if (action === 'move') expect(model.position).toBe(0);
    }
  }
);

test('disabled continuation leaves multiline text paste after qquad native', () => {
  const { model } = setup(String.raw`x=1\qquad\text{Units}`);
  model.mathfield.options.experimentalRowContinuation = false;
  model.position = model.lastOffset;
  model.mode = 'text';
  expect(new TextModeEditor().onPaste(model.mathfield, 'a\nb')).toBe(true);
  expect(model.getValue()).toContain('Units');
});
