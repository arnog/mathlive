/** Model only: normalized intents and scoped observations, never native effects. */
import type { ContinuationFamily } from '../common/continuation-roles';
export {
  continuationFamily,
  describeAxisOrder,
  axisOrderBounds,
} from '../common/continuation-roles';
const bounds = Object.freeze({ axes: 8, rules: 32 });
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
  candidates: { id: string; priority: number; enabled: boolean }[];
  chosen: string | null;
  after: State;
  native: string;
};
export type Rule = {
  id: string;
  from: Control[];
  to: Control;
  event: Event['type'];
  priority: number;
  reason: string;
  guard: (s: State, e: Event) => boolean;
  apply: (s: State, e: Event) => State;
};
const generated = (s: State) =>
  s.pending?.origin === 'generated' && s.pending.text === '';
export const rules: readonly Rule[] = [
  ...([Control.suggested, Control.cleared] as const).map((control): Rule => ({
    id:
      control === Control.suggested
        ? 'recover-empty-prefix'
        : 'recover-empty-without-prefix',
    from: [Control.written],
    to: control,
    event: 'observe-empty',
    priority: 10,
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
    priority: 10,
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
    priority: 10,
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
    priority: 10,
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
    priority: 10,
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
    priority: 10,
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
    priority: 10,
    reason: 'delete prefix without losing axis or row',
    guard: (s) => generated(s) && s.pending!.operator !== null,
    apply: (s) => ({ ...s, pending: { ...s.pending!, operator: null } }),
  },
  {
    id: 'cancel-empty-generated-row',
    from: [Control.cleared],
    to: Control.complete,
    event: 'backspace',
    priority: 10,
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
    priority: 10,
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
    priority: 10,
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
    s.axes.length <= bounds.axes &&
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
export function decide(
  before: State,
  event: Event,
  table: readonly Rule[] = rules
): Decision {
  if (
    new Set(table.map((r) => r.id)).size !== table.length ||
    table.length > bounds.rules ||
    table.some((r) => !Number.isFinite(r.priority))
  ) {
    return {
      disposition: 'blocked',
      reason: 'invalid-rule-table',
      candidates: [],
      chosen: null,
      after: structuredClone(before),
      native: 'NOT_RUN',
    };
  }
  if (!valid(before)) {
    return {
      disposition: 'blocked',
      reason: 'invalid-or-cross-scope-state',
      candidates: [],
      chosen: null,
      after: structuredClone(before),
      native: 'NOT_RUN',
    };
  }
  if (
    before.axes.some((a) => a.family === 'unknown' || a.family === 'type-arrow')
  ) {
    return {
      disposition: 'delegate',
      reason: 'unresolved-axis-family',
      candidates: [],
      chosen: null,
      after: structuredClone(before),
      native: 'NOT_RUN',
    };
  }
  if (before.context !== 'eligible') {
    return {
      disposition: 'delegate',
      reason: 'native-context-priority',
      candidates: [],
      chosen: null,
      after: structuredClone(before),
      native: 'NOT_RUN',
    };
  }
  const candidates = table.map((r) => ({
    id: r.id,
    priority: r.priority,
    enabled:
      r.from.includes(before.control) &&
      r.event === event.type &&
      r.guard(structuredClone(before), structuredClone(event)),
  }));
  const enabled = candidates
    .filter((c) => c.enabled)
    .sort((a, b) => b.priority - a.priority);
  if (!enabled.length) {
    return {
      disposition: 'delegate',
      reason: 'outside-supported-slice',
      candidates,
      chosen: null,
      after: structuredClone(before),
      native: 'NOT_RUN',
    };
  }
  if (enabled.length > 1 && enabled[0].priority === enabled[1].priority) {
    return {
      disposition: 'blocked',
      reason: 'ambiguous-guards',
      candidates,
      chosen: null,
      after: structuredClone(before),
      native: 'NOT_RUN',
    };
  }
  const rule = table.find((r) => r.id === enabled[0].id)!;
  const after = {
    ...rule.apply(structuredClone(before), structuredClone(event)),
    control: rule.to,
  };
  if (
    !valid(after) ||
    after.axes.length !== before.axes.length ||
    after.axes.some(
      (a, i) => a.id !== before.axes[i].id || a.scope !== before.axes[i].scope
    )
  ) {
    return {
      disposition: 'blocked',
      reason: 'invalid-model-plan',
      candidates,
      chosen: rule.id,
      after: structuredClone(before),
      native: 'NOT_RUN',
    };
  }
  return {
    disposition: 'model_only',
    reason: rule.reason,
    candidates,
    chosen: rule.id,
    after,
    native: 'NOT_RUN',
  };
}
