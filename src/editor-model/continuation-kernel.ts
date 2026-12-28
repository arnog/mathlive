/** Model only: normalized intents and scoped observations, never native effects. */
import type { ContinuationFamily } from '../common/continuation-roles';
export {
  continuationFamily,
  describeAxisOrder,
  axisOrderBounds,
} from '../common/continuation-roles';
const MAX_AXES = 8;
export type Family = 'root' | ContinuationFamily | 'unknown' | 'type-arrow';
export const Control = {
  complete: 'C',
  suggested: 'A',
  cleared: 'B',
  written: 'W',
  reserved: 'M',
} as const;
export type Control = (typeof Control)[keyof typeof Control];
export type Axis = {
  id: string;
  scope: string;
  family: Family;
  symbol: string | null;
};
export type State = {
  control: Control;
  scope: string;
  axes: Axis[];
  active: number;
  caret: string;
  context: 'eligible' | 'composition' | 'command' | 'nested' | 'selection';
  pending: null | {
    id: string;
    origin: 'generated';
    text: string;
    operator: string | null;
    returnCaret: string;
    returnActive: number;
  };
};
export type Event = {
  type:
    | 'continue'
    | 'descend'
    | 'ascend'
    | 'center'
    | 'backspace'
    | 'replace'
    | 'observe-empty';
  /** Native grammar recognized the entire operand at the active cell end. */
  completeOperand?: boolean;
  empty?: {
    scope: string;
    axis: string;
    caret: string;
    text: string;
    operator: string | null;
  };
  text?: string;
  family?: Family;
};
export type Decision = {
  disposition: 'blocked' | 'delegate' | 'model_only';
  reason: string;
  chosen: string | null;
  after: State;
};
type Rule = {
  id: string;
  from: Control[];
  to: Control;
  event: Event['type'];
  reason: string;
  guard: (s: State, e: Event) => boolean;
  apply: (s: State, e: Event) => State;
};
const generated = (s: State) =>
  s.pending?.origin === 'generated' && s.pending.text === '';
const rules: readonly Rule[] = [
  ...([Control.suggested, Control.cleared] as const).map((control): Rule => ({
    id:
      control === Control.suggested
        ? 'recover-empty-prefix'
        : 'recover-empty-without-prefix',
    from: [Control.written],
    to: control,
    event: 'observe-empty',
    reason: 'native empty observation retains generated origin and scoped axis',
    guard: (s, e) =>
      !!s.pending &&
      s.pending.text !== '' &&
      e.empty?.text === '' &&
      e.empty.scope === s.scope &&
      e.empty.axis === s.axes[s.active].id &&
      e.empty.caret.length > 0 &&
      e.empty.operator === s.pending.operator &&
      (control === Control.suggested
        ? s.pending.operator !== null || s.active === 0
        : s.pending.operator === null && s.active > 0),
    apply: (s, e) => ({
      ...s,
      caret: e.empty!.caret,
      pending: { ...s.pending!, text: '' },
    }),
  })),

  {
    id: 'continue',
    from: [Control.complete],
    to: Control.suggested,
    event: 'continue',
    reason: 'completed eligible row continues active axis',
    guard: (s) => !s.pending,
    apply: (s) => ({
      ...s,
      caret: s.active === 0 ? 'root:start' : s.axes[s.active].id + ':start',
      pending: {
        id: 'pending:' + s.scope,
        origin: 'generated',
        text: '',
        operator: s.axes[s.active].symbol,
        returnCaret: s.caret,
        returnActive: s.active,
      },
    }),
  },
  {
    id: 'descend-after-operand',
    from: [Control.written],
    to: Control.suggested,
    event: 'descend',
    reason:
      'written expression after a generated connector reaches its existing relation',
    guard: (s, e) =>
      e.completeOperand === true &&
      !!s.pending?.text &&
      s.pending.operator === s.axes[s.active].symbol &&
      ['equivalence', 'implication'].includes(s.axes[s.active].family) &&
      s.axes[s.active + 1]?.family === 'relation',
    apply: (s) => ({
      ...s,
      active: s.active + 1,
      caret: s.axes[s.active + 1].id + ':start',
      pending: {
        ...s.pending!,
        text: '',
        operator: s.axes[s.active + 1].symbol,
      },
    }),
  },
  {
    id: 'descend',
    from: [Control.suggested],
    to: Control.suggested,
    event: 'descend',
    reason: 'existing deeper axis only',
    guard: (s) => generated(s) && s.active + 1 < s.axes.length,
    apply: (s) => ({
      ...s,
      active: s.active + 1,
      caret: s.axes[s.active + 1].id + ':start',
      pending: { ...s.pending!, operator: s.axes[s.active + 1].symbol },
    }),
  },
  {
    id: 'ascend',
    from: [Control.suggested],
    to: Control.suggested,
    event: 'ascend',
    reason: 'existing parent axis; root left start',
    guard: (s) => generated(s) && s.active > 0,
    apply: (s) => ({
      ...s,
      active: s.active - 1,
      caret: s.active === 1 ? 'root:start' : s.axes[s.active - 1].id + ':start',
      pending: { ...s.pending!, operator: s.axes[s.active - 1].symbol },
    }),
  },
  {
    id: 'center-empty-generated-row',
    from: [Control.suggested, Control.cleared],
    to: Control.suggested,
    event: 'center',
    reason: 'retain the current empty row at the mathematical block center',
    guard: (s) => generated(s) && s.active > 0,
    apply: (s) => ({
      ...s,
      active: 0,
      caret: 'root:start',
      pending: { ...s.pending!, operator: null },
    }),
  },
  {
    id: 'delete-generated-prefix',
    from: [Control.suggested],
    to: Control.cleared,
    event: 'backspace',
    reason: 'delete prefix without losing axis or row',
    guard: (s) => generated(s) && s.pending!.operator !== null,
    apply: (s) => ({ ...s, pending: { ...s.pending!, operator: null } }),
  },
  {
    id: 'cancel-empty-generated-row',
    from: [Control.cleared],
    to: Control.complete,
    event: 'backspace',
    reason: 'restore preceding logical caret',
    guard: (s) => generated(s) && s.pending!.operator === null,
    apply: (s) => ({
      ...s,
      caret: s.pending!.returnCaret,
      active: s.pending!.returnActive,
      pending: null,
    }),
  },
  {
    id: 'cancel-empty-root-row',
    from: [Control.suggested],
    to: Control.complete,
    event: 'backspace',
    reason: 'cancel untouched generated root without inventing a prefix',
    guard: (s) =>
      generated(s) && s.active === 0 && s.pending!.operator === null,
    apply: (s) => ({
      ...s,
      caret: s.pending!.returnCaret,
      active: s.pending!.returnActive,
      pending: null,
    }),
  },
  {
    id: 'replace-compatible-prefix',
    from: [Control.suggested, Control.cleared],
    to: Control.suggested,
    event: 'replace',
    reason: 'preserve scoped axis identity and symbol memory',
    guard: (s, e) =>
      generated(s) &&
      !!e.text &&
      e.family === s.axes[s.active].family &&
      e.family !== 'root',
    apply: (s, e) => ({
      ...s,
      axes: s.axes.map((a, i) =>
        i === s.active ? { ...a, symbol: e.text! } : a
      ),
      pending: { ...s.pending!, operator: e.text! },
    }),
  },
];
function valid(s: State): boolean {
  return (
    s.axes.length > 0 &&
    s.axes.length <= MAX_AXES &&
    Number.isInteger(s.active) &&
    s.active >= 0 &&
    s.active < s.axes.length &&
    s.axes[0].family === 'root' &&
    s.axes[0].symbol === null &&
    new Set(s.axes.map((a) => a.id)).size === s.axes.length &&
    s.axes.every((a) => a.scope === s.scope) &&
    Object.values(Control).includes(s.control) &&
    (s.pending === null
      ? s.control === Control.complete || s.control === Control.reserved
      : s.control !== Control.complete &&
        s.pending.origin === 'generated' &&
        Number.isInteger(s.pending.returnActive) &&
        s.pending.returnActive >= 0 &&
        s.pending.returnActive < s.axes.length)
  );
}

export function decide(before: State, event: Event): Decision {
  const reject = (
    disposition: 'blocked' | 'delegate',
    reason: string,
    chosen: string | null = null
  ): Decision => ({ disposition, reason, chosen, after: before });
  if (!valid(before)) return reject('blocked', 'invalid-or-cross-scope-state');
  if (
    before.axes.some((a) => a.family === 'unknown' || a.family === 'type-arrow')
  )
    return reject('delegate', 'unresolved-axis-family');
  if (before.context !== 'eligible')
    return reject('delegate', 'native-context-priority');

  // Rules are pure and have equal precedence. Never resolve an ambiguous
  // transition by relying on declaration order.
  const enabled = rules.filter(
    (r) =>
      r.event === event.type &&
      r.from.includes(before.control) &&
      r.guard(before, event)
  );
  if (!enabled.length) return reject('delegate', 'outside-supported-slice');
  if (enabled.length !== 1) return reject('blocked', 'ambiguous-guards');
  const rule = enabled[0];
  const after = { ...rule.apply(before, event), control: rule.to };
  if (
    !valid(after) ||
    after.axes.length !== before.axes.length ||
    after.axes.some(
      (a, i) => a.id !== before.axes[i].id || a.scope !== before.axes[i].scope
    )
  )
    return reject('blocked', 'invalid-model-plan', rule.id);
  return {
    disposition: 'model_only',
    reason: rule.reason,
    chosen: rule.id,
    after,
  };
}
