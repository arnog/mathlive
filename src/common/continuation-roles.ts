/** Pure role data shared by native history validation and the canonical EFSM.
 * These are existing scoped math axes, not a parser or a proof of a predicate.
 */
export type ContinuationFamily = 'relation' | 'equivalence' | 'implication';
export const axisOrderBounds = Object.freeze({ mathAxes: 4 });
// Only conventional derivation steps. A TeX mrel alone (e.g. a function
// arrow or membership) says nothing about whether a writer repeats it.
const equivalences = new Set([
  '\\iff',
  '\\Leftrightarrow',
  '\\Longleftrightarrow',
]);
const implications = new Set([
  '\\implies',
  '\\impliedby',
  '\\Rightarrow',
  '\\Leftarrow',
  '\\Longrightarrow',
  '\\Longleftarrow',
]);
const comparisons = new Set([
  '=',
  '<',
  '>',
  '\\le',
  '\\leq',
  '\\ge',
  '\\geq',
  '\\ne',
  '\\neq',
]);
const definitions = new Set(['\\coloneq', '\\coloneqq', '\\colonequals']);
const relations = new Set([
  ...comparisons,
  ...definitions,
  '\\approx',
  '\\sim',
  '\\simeq',
  '\\equiv',
  '\\cong',
  '\\subset',
  '\\subseteq',
  '\\supset',
  '\\supseteq',
  '\\propto',
]);
export function continuationFamily(
  prefix: Readonly<Record<string, unknown>> | undefined
): ContinuationFamily {
  const cmd = String(prefix?.command ?? '');
  return equivalences.has(cmd)
    ? 'equivalence'
    : implications.has(cmd)
      ? 'implication'
      : 'relation';
}
export function isLogicalConnector(command?: string): boolean {
  return !!command && (equivalences.has(command) || implications.has(command));
}
export function isContinuationCommand(command: string): boolean {
  return relations.has(command) || isLogicalConnector(command);
}
export function isDefinition(command: string): boolean {
  return definitions.has(command);
}
export function compatibleChain(commands: string[]): boolean {
  return (
    commands.every((c) => comparisons.has(c)) ||
    commands.every((c) => c === commands[0])
  );
}
export function describeAxisOrder(families: readonly string[]): {
  kind: 'ordered' | 'ambiguous' | 'unsupported';
  families: readonly string[];
  reason?: string;
} {
  const observed = [...families];
  const result = { families: observed };
  if (!observed.length || observed.length > axisOrderBounds.mathAxes)
    return { ...result, kind: 'unsupported', reason: 'axis-bound' };
  if (
    observed.some(
      (f) => !['relation', 'equivalence', 'implication'].includes(f)
    )
  )
    return { ...result, kind: 'ambiguous', reason: 'unknown-family' };
  const relations = observed.reduce<number[]>((positions, f, i) => {
    if (f === 'relation') positions.push(i);
    return positions;
  }, []);
  if (
    relations.length > 1 ||
    (relations.length === 1 && relations[0] !== observed.length - 1)
  )
    return { ...result, kind: 'ambiguous', reason: 'relation-is-final-only' };
  return { ...result, kind: 'ordered' };
}
