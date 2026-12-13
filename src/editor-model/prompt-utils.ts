import type { Atom } from '../core/atom';
import type { PromptAtom } from '../atoms/prompt';

/** An unlocked descendant cannot bypass any enclosing prompt lock. */
export function isWithinUnlockedPrompt(atom: Atom | undefined): boolean {
  let inPrompt = false;
  for (; atom; atom = atom.parent) {
    if (atom.type !== 'prompt') continue;
    if ((atom as PromptAtom).locked) return false;
    inPrompt = true;
  }
  return inPrompt;
}
