import { isWithinUnlockedPrompt } from './prompt-utils';
import { isBrowser } from '../ui/utils/capabilities';

import { Atom } from '../core/atom';
import { ArrayAtom } from '../atoms/array';
import { SubsupAtom } from '../atoms/subsup';
import { register } from '../editor/commands';

import { move, skip } from './commands';
import type { _Model } from './model-private';
import type { BranchName } from 'core/types';
import { isArray } from '../common/types';

export function moveAfterParent(model: _Model): boolean {
  const previousPosition = model.position;
  const parent = model.at(previousPosition).parent;
  // Do nothing if at the root.
  if (!parent?.parent) {
    model.announce('plonk');
    return false;
  }

  model.position = model.offsetOf(parent);
  model.mathfield.stopCoalescingUndo();
  model.announce('move', previousPosition);
  return true;
}

function superscriptDepth(model: _Model): number {
  let result = 0;
  let atom: Atom | undefined = model.at(model.position);
  let wasSuperscript = false;
  while (atom) {
    if (!atom.hasEmptyBranch('superscript')) {
      result += 1;
      wasSuperscript = true;
    } else if (!atom.hasEmptyBranch('subscript')) wasSuperscript = false;

    atom = atom.parent;
  }

  return wasSuperscript ? result : 0;
}

function subscriptDepth(model: _Model): number {
  let result = 0;
  let atom: Atom | undefined = model.at(model.position);
  let wasSubscript = false;
  while (atom) {
    if (!atom.hasEmptyBranch('subscript')) {
      result += 1;
      wasSubscript = true;
    } else if (!atom.hasEmptyBranch('superscript')) wasSubscript = false;

    atom = atom.parent;
  }

  return wasSubscript ? result : 0;
}

/**
 * Switch the cursor to the superscript and select it. If there is no subscript
 * yet, create one.
 */
function moveToSuperscript(model: _Model): boolean {
  model.collapseSelection();
  if (superscriptDepth(model) >= model.mathfield.options.scriptDepth[1]) {
    model.announce('plonk');
    return false;
  }

  let target = model.at(model.position);

  if (target.subsupPlacement === undefined) {
    // This atom can't have a superscript/subscript:
    // add an adjacent `subsup` atom instead.
    let subsup = target.rightSibling;
    if (subsup?.type !== 'subsup') {
      subsup = new SubsupAtom({ style: target.style });
      target.parent!.addChildAfter(subsup, target);
    }

    target = subsup!;
  }

  // Ensure there is a superscript branch
  target.createBranch('superscript');
  model.setSelection(
    model.getSiblingsRange(model.offsetOf(target.superscript![0]))
  );

  return true;
}

/**
 * Switch the cursor to the subscript and select it. If there is no subscript
 * yet, create one.
 */
function moveToSubscript(model: _Model): boolean {
  model.collapseSelection();
  if (subscriptDepth(model) >= model.mathfield.options.scriptDepth[0]) {
    model.announce('plonk');
    return false;
  }

  let target = model.at(model.position);

  if (target.subsupPlacement === undefined) {
    // This atom can't have a superscript/subscript:
    // add an adjacent `subsup` atom instead.
    let subsup = target.rightSibling;
    if (subsup?.type !== 'subsup') {
      subsup = new SubsupAtom({ style: target.style });
      target.parent!.addChildAfter(subsup, target);
    }

    target = subsup!;
  }

  // Ensure there is a subscript branch
  target.createBranch('subscript');
  model.setSelection(
    model.getSiblingsRange(model.offsetOf(target.subscript![0]))
  );
  return true;
}

/**
 * Return an array of tabbable elements, approximately in the order a browser
 * would (the browsers are inconsistent), which is first by accounting
 * for non-null tabIndex, then null tabIndex, then document order of focusable
 * elements.
 */
function getTabbableElements(): HTMLElement[] {
  function tabbable(element: HTMLElement) {
    const regularTabbables: HTMLElement[] = [];
    const orderedTabbables: {
      documentOrder: number;
      tabIndex: number;
      node: HTMLElement;
    }[] = [];

    const candidates = [
      ...element.querySelectorAll<HTMLElement>(`input, select, textarea, a[href], button,
        [tabindex], audio[controls], video[controls],
        [contenteditable]:not([contenteditable="false"]), details>summary`),
    ].filter(isNodeMatchingSelectorTabbable);
    candidates.forEach((candidate, i) => {
      const candidateTabindex = getTabindex(candidate);
      if (candidateTabindex === 0) regularTabbables.push(candidate);
      else {
        orderedTabbables.push({
          documentOrder: i,
          tabIndex: candidateTabindex,
          node: candidate,
        });
      }
    });

    return orderedTabbables
      .sort((a, b) =>
        a.tabIndex === b.tabIndex
          ? a.documentOrder - b.documentOrder
          : a.tabIndex - b.tabIndex
      )
      .map((a) => a.node)
      .concat(regularTabbables);
  }

  function isNodeMatchingSelectorTabbable(element: HTMLElement): boolean {
    if (
      !isNodeMatchingSelectorFocusable(element) ||
      isNonTabbableRadio(element) ||
      getTabindex(element) < 0
    )
      return false;

    return true;
  }

  function isNodeMatchingSelectorFocusable(node) {
    if (
      node.disabled ||
      (node.type === 'hidden' && node.tagName.toUpperCase() === 'INPUT') ||
      isHidden(node)
    )
      return false;

    return true;
  }

  function getTabindex(node: HTMLElement): number {
    const tabindexAttr = Number.parseInt(
      node.getAttribute('tabindex') ?? 'NaN',
      10
    );

    if (!Number.isNaN(tabindexAttr)) return tabindexAttr;

    // Browsers do not return `tabIndex` correctly for contentEditable nodes;
    // so if they don't have a tabindex attribute specifically set, assume it's 0.
    if (node.contentEditable === 'true') return 0;

    // In Chrome, <audio controls/> and <video controls/> elements get a default
    //  `tabIndex` of -1 when the 'tabindex' attribute isn't specified in the DOM,
    //  yet they are still part of the regular tab order; in FF, they get a default
    //  `tabIndex` of 0; since Chrome still puts those elements in the regular tab
    //  order, consider their tab index to be 0
    if (
      (node.nodeName === 'AUDIO' || node.nodeName === 'VIDEO') &&
      node.getAttribute('tabindex') === null
    )
      return 0;

    return node.tabIndex;
  }

  function isNonTabbableRadio(node: HTMLElement): boolean {
    return (
      node.tagName.toUpperCase() === 'INPUT' &&
      (node as HTMLInputElement).type === 'radio' &&
      !isTabbableRadio(node as HTMLInputElement)
    );
  }

  function getCheckedRadio(nodes, form) {
    for (const node of nodes)
      if (node.checked && node.form === form) return node;

    return null;
  }

  function isTabbableRadio(node: HTMLInputElement): boolean {
    if (!node.name) return true;

    const radioScope = node.form ?? node.ownerDocument;
    const radioSet = radioScope.querySelectorAll(
      'input[type="radio"][name="' + node.name + '"]'
    );
    const checked = getCheckedRadio(radioSet, node.form);
    return !checked || checked === node;
  }

  function isHidden(element: HTMLElement) {
    if (
      !isBrowser() ||
      element === document.activeElement ||
      element.contains(document.activeElement)
    )
      return false;

    if (getComputedStyle(element).visibility === 'hidden') return true;

    // Note that browsers generally don't consider the bounding rect
    // as a criteria to determine if an item is focusable, but we want
    // to exclude the invisible textareas used to capture keyoard input.
    const bounds = element.getBoundingClientRect();
    if (bounds.width === 0 || bounds.height === 0) return true;

    while (element) {
      if (getComputedStyle(element).display === 'none') return true;
      element = element.parentElement!;
    }

    return false;
  }

  if (!isBrowser()) return [];
  return tabbable(document.body);
}

// Select all the children of an atom, or a branch
function select(
  model: _Model,
  target: Atom | readonly Atom[],
  direction: 'backward' | 'forward' = 'forward'
): boolean {
  const previousPosition = model.position;
  if (isArray(target)) {
    // The target is a branch. Select all the atoms in the branch
    const first = model.offsetOf(target[0]);
    const last = model.offsetOf(target[target.length - 1]);
    if (direction === 'forward') model.setSelection(first, last);
    else model.setSelection(last, first);
    model.announce('move', previousPosition);
    model.mathfield.stopCoalescingUndo();
    return true;
  }
  if (direction === 'forward')
    return select(model, [target.leftSibling, target]);
  return select(model, [target, target.leftSibling]);
}

function leapTo(model: _Model, target: Atom | number): boolean {
  const previousPosition = model.position;

  if (typeof target === 'number') target = model.at(target);
  // Set the selection to the next leap target
  if (target.type === 'prompt') {
    model.setSelection(
      model.offsetOf(target.firstChild),
      model.offsetOf(target.lastChild)
    );
  } else {
    const newPosition = model.offsetOf(target);
    if (target.type === 'placeholder')
      model.setSelection(newPosition - 1, newPosition);
    else model.position = newPosition;
  }
  model.announce('move', previousPosition);
  model.mathfield.stopCoalescingUndo();
  return true;
}

/**
 * Move to the next/previous leap target: placeholder, editable prompt or
 * empty child list.
 * @return `false` if no placeholder found and did not move
 */
function leap(model: _Model, dir: 'forward' | 'backward'): boolean {
  const dist = dir === 'forward' ? 1 : -1;

  // If we're already at a placeholder, move by one more (the placeholder
  // is right after the insertion point)
  if (model.at(model.anchor).type === 'placeholder') move(model, dir);

  let origin: number;

  // If we're in a prompt, start looking after/before the prompt
  const parentPrompt = model.at(model.anchor).parentPrompt;
  if (parentPrompt) {
    if (dir === 'forward') origin = model.offsetOf(parentPrompt) + 1;
    else origin = model.offsetOf(parentPrompt.leftSibling);
  } else origin = Math.max(model.position + dist, 0);

  const target = leapTarget(model, origin, dir);

  // If no leap target was found, call handler or move to the next focusable
  // element in the document
  if (
    !target ||
    (dir === 'forward' && model.offsetOf(target) < origin) ||
    (dir === 'backward' && model.offsetOf(target) > origin)
  ) {
    const success =
      model.mathfield.host?.dispatchEvent(
        new CustomEvent('move-out', {
          detail: { direction: dir },
          cancelable: true,
          bubbles: true,
          composed: true,
        })
      ) ?? true;

    if (!success) {
      model.announce('plonk');
      return false;
    }

    const tabbable = getTabbableElements();

    // If there are no other elements to focus, plonk.
    if (!document.activeElement || tabbable.length <= 1) {
      model.announce('plonk');
      return false;
    }

    //
    // Focus on next/previous tabbable element
    //
    let index = tabbable.indexOf(document.activeElement as HTMLElement) + dist;
    if (index < 0) index = tabbable.length - 1;
    if (index >= tabbable.length) index = 0;

    tabbable[index].focus();

    model.mathfield.stopCoalescingUndo();
    return true;
  }

  // Set the selection to the next leap target
  leapTo(model, target);

  return true;
}

/** Read-only probe of the same native placeholder/prompt/empty-branch search.
 * A caller may exclude its own outer-layout sentinels, never inner targets.
 */
export function hasNativeTabTarget(
  model: _Model,
  dir: 'forward' | 'backward',
  eligible: (atom: Atom) => boolean = () => true
): boolean {
  const prompt = model.at(model.anchor).parentPrompt;
  const origin = prompt
    ? dir === 'forward'
      ? model.offsetOf(prompt) + 1
      : model.offsetOf(prompt.leftSibling)
    : Math.max(model.position + (dir === 'forward' ? 1 : -1), 0);
  const target = leapTarget(model, origin, dir, eligible);
  // Native leap uses a wrapped result to leave the field, not to select that
  // target. Host fallback follows the explicitly chosen outer editing scope.
  if (target) {
    const offset = model.offsetOf(target);
    if (dir === 'forward' ? offset >= origin : offset <= origin) return true;
  }
  // Existing mathematical sibling groups also precede outer axis navigation.
  // Owned comment text-mode navigation has its own explicit policy.
  return (
    model.mode === 'math' &&
    !!findSibling(
      model,
      model.at(model.position),
      (atom) =>
        eligible(atom) && (atom.type === 'leftright' || atom.type === 'text'),
      dir
    )
  );
}

// Candidate leap targets are atoms of type 'placeholder' or
// 'prompt' or empty children list (except for the root:
// if the root is empty, it is not a valid leap target)

function leapTarget(
  model: _Model,
  origin = 0,
  dir: 'forward' | 'backward' = 'forward',
  eligible: (atom: Atom) => boolean = () => true
): Atom | undefined {
  return model.findAtom(
    (atom) =>
      eligible(atom) &&
      (!model.mathfield.readOnly || isWithinUnlockedPrompt(atom)) &&
      (atom.type === 'placeholder' ||
        atom.type === 'prompt' ||
        (!model.mathfield.readOnly &&
          atom.treeDepth > 2 &&
          ((atom.isFirstSibling && atom.isLastSibling) ||
            (atom.type === 'text' &&
              atom.mode === 'text' &&
              atom.value === '')))),
    origin,
    dir
  );
}

/**
 * If cursor is currently in:
 * - superscript: move to subscript, creating it if necessary
 * - subscript: move to superscript, creating it if necessary
 * - numerator: move to denominator
 * - denominator: move to numerator
 * - otherwise: move to superscript
 */
register(
  {
    moveToOpposite: (model: _Model): boolean => {
      const OPPOSITE_RELATIONS = {
        superscript: 'subscript',
        subscript: 'superscript',
        above: 'below',
        below: 'above',
      };
      const cursor = model.at(model.position);
      const { parent } = cursor;
      if (!parent) {
        model.announce('plonk');
        return false;
      }

      const relation = cursor.parentBranch;
      let oppositeRelation: BranchName | undefined;
      if (typeof relation === 'string')
        oppositeRelation = OPPOSITE_RELATIONS[relation];

      if (!oppositeRelation) {
        const result = cursor.subsupPlacement
          ? moveToSubscript(model)
          : moveToSuperscript(model);

        model.mathfield.stopCoalescingUndo();
        return result;
      }

      if (!parent.branch(oppositeRelation)) {
        // Don't have children of the opposite relation yet
        // Add them
        parent.createBranch(oppositeRelation);
      }

      const result = model.setSelection(
        model.getBranchRange(model.offsetOf(parent), oppositeRelation)
      );
      model.mathfield.stopCoalescingUndo();
      return result;
    },
    moveBeforeParent: (model: _Model): boolean => {
      const { parent } = model.at(model.position);
      if (!parent) {
        model.announce('plonk');
        return false;
      }

      model.position = model.offsetOf(parent);
      model.mathfield.stopCoalescingUndo();
      return true;
    },
    moveAfterParent: (model: _Model): boolean => moveAfterParent(model),

    moveToNextChar: (model: _Model): boolean => move(model, 'forward'),
    moveToPreviousChar: (model: _Model): boolean => move(model, 'backward'),
    moveUp: (model: _Model): boolean => move(model, 'upward'),
    moveDown: (model: _Model): boolean => move(model, 'downward'),
    moveToNextWord: (model: _Model): boolean => skip(model, 'forward'),
    moveToPreviousWord: (model: _Model): boolean => skip(model, 'backward'),
    moveToGroupStart: (model: _Model): boolean => {
      const pos = model.offsetOf(model.at(model.position).firstSibling);
      if (pos === model.position) {
        model.announce('plonk');
        return false;
      }

      model.position = pos;
      model.mathfield.stopCoalescingUndo();
      return true;
    },
    moveToGroupEnd: (model: _Model): boolean => {
      const pos = model.offsetOf(model.at(model.position).lastSibling);
      if (pos === model.position) {
        model.announce('plonk');
        return false;
      }

      model.position = pos;
      model.mathfield.stopCoalescingUndo();
      return true;
    },
    moveToNextGroup: (model: _Model): boolean => {
      //
      // 1/ If at the end of the matfield, leap to next tabbable element
      //
      if (
        model.position === model.lastOffset &&
        model.anchor === model.lastOffset
      )
        return leap(model, 'forward');

      //
      // 2/ If in text zone, move to first non-text atom
      //
      const atom = model.at(model.position);
      const mode = atom.mode;
      if (mode === 'text' && !(atom.type === 'text' && atom.value === '')) {
        if (model.selectionIsCollapsed) {
          // 2.1/ Select entire zone
          let first = atom;
          while (first?.mode === 'text') first = first.leftSibling;
          let last = atom;
          while (last.rightSibling?.mode === 'text') last = last.rightSibling;
          if (first && last) return select(model, [first, last]);
        }
        if (atom.rightSibling?.mode === 'text') {
          let next = atom;
          while (next?.mode === 'text') next = next.rightSibling;
          // Leap to after text zone
          if (next) {
            leapTo(model, next.leftSibling ?? next);
            model.mathfield.switchMode('math');
            return true;
          }
          // If text zone is last zone, move to end of mathfield
          return leapTo(model, model.lastOffset);
        }
      }

      //
      // 3/ Find a placeholder, a prompt or empty group.
      // They have priority over other options below
      //

      // If we're in a prompt, start looking after the prompt
      const parentPrompt = model.at(model.anchor).parentPrompt;
      const origin = parentPrompt
        ? model.offsetOf(parentPrompt) + 1
        : Math.max(model.position + 1, 0);

      const target = leapTarget(model, origin, 'forward');
      if (target && model.offsetOf(target) < origin)
        return leap(model, 'forward');

      if (target) return leapTo(model, target);

      //
      // ?/ @todo In LaTeX mode, do something?
      //

      //
      // 4/ In math zone, move to sibling branch, or out of parent
      //
      //
      // 4.1/ Find the next eligible sibling group
      //
      const sibling = findSibling(
        model,
        atom,
        (x) => x.type === 'leftright' || x.type === 'text',
        'forward'
      );

      if (sibling) {
        // If found a text atom, select the entire zone
        if (sibling.mode === 'text') {
          let last = sibling;
          while (last.rightSibling?.mode === 'text') last = last.rightSibling;
          return select(model, [sibling.leftSibling ?? sibling, last]);
        }
        return select(model, sibling);
      }

      const parent = atom.parent;
      if (parent) {
        // 4.2/ Select parent if leftright or surd without index
        if (parent.type === 'leftright' || parent.type === 'surd')
          return select(model, parent);

        // 4.3/ If in the subscript of an atom, try its superscript
        if (atom.parentBranch === 'subscript' && parent.superscript)
          return select(model, parent.superscript);

        // 4.4/ If an above branch, try below
        if (atom.parentBranch === 'above' && parent.below)
          return select(model, parent.below);

        // 4.5/ If in a branch (with no "sister" branch), move after parent
        if (
          atom.parentBranch === 'superscript' ||
          atom.parentBranch === 'subscript'
        )
          return leapTo(model, parent);
        if (atom.parentBranch === 'above' || atom.parentBranch === 'below')
          return select(model, parent);
      }

      // 4.6/ No eligible group found, move to end of mathfield
      return leapTo(model, model.lastOffset);
    },
    moveToPreviousGroup: (model: _Model): boolean => {
      //
      // 1/ If at the start of the matfield, leap to previous tabbable element
      //
      if (model.position === 0 && model.anchor === 0)
        return leap(model, 'backward');

      //
      // 2/ If in text zone, move to first text atom
      //

      let atom = model.at(model.position);
      const mode = atom.mode;
      if (mode === 'text' && !(atom.type === 'text' && atom.value === '')) {
        if (model.selectionIsCollapsed) {
          // 2.1/ Select entire zone
          let first = atom;
          while (first?.mode === 'text') first = first.leftSibling;
          let last = atom;
          while (last.rightSibling?.mode === 'text') last = last.rightSibling;
          if (first && last) return select(model, [first, last]);
        }
        while (atom?.mode === 'text') atom = atom.leftSibling;
        if (atom) return leapTo(model, atom);
        // If text zone is first zone, move to start of mathfield
        return leapTo(model, 0);
      }

      //
      // 3/ Find a placeholder, a prompt or empty group.
      //
      // If we're in a prompt, start looking before the prompt
      const parentPrompt = model.at(model.anchor).parentPrompt;
      const origin = parentPrompt
        ? model.offsetOf(parentPrompt.leftSibling)
        : Math.max(model.position - 1, 0);

      const target = leapTarget(model, origin, 'backward');
      if (target && model.offsetOf(target) > origin)
        return leap(model, 'backward');

      if (target) return leapTo(model, target);

      //
      // 4/ In math zone, move to sibling branch, or out of parent
      //
      if (mode === 'math') {
        //
        // 4.1/ Find the previous eligible sibling group
        //
        const sibling = findSibling(
          model,
          atom,
          (x) => x.type === 'leftright' || x.type === 'text',
          'backward'
        );

        if (sibling) {
          // If found a text atom, select the entire zone
          if (sibling.mode === 'text') {
            let first = sibling;
            while (first?.mode === 'text') first = first.leftSibling;
            return select(model, [sibling, first]);
          }
          return select(model, sibling);
        }

        const parent = atom.parent;
        if (parent) {
          // 4.2/ Select parent if leftright or surd without index
          if (parent.type === 'leftright' || parent.type === 'surd')
            return select(model, parent);

          // 4.3/ If in the superscript of an atom, try its subscript
          if (atom.parentBranch === 'superscript' && parent.subscript)
            return select(model, parent.subscript);

          // 4.4/ If in a below branch, try above
          if (atom.parentBranch === 'below' && parent.above)
            return select(model, parent.above);

          // 4.5/ If in a branch (with no "sister" branch), move after parent
          if (
            atom.parentBranch === 'superscript' ||
            atom.parentBranch === 'subscript'
          )
            return leapTo(model, parent);
          if (atom.parentBranch === 'above' || atom.parentBranch === 'below')
            return select(model, parent);
        }

        // 4.6/ No eligible group found, move to start of mathfield
        return leapTo(model, 0);
      }
      //
      // 5/ @todo In LaTeX mode, do something?
      //
      return false;
    },
    moveToMathfieldStart: (model: _Model): boolean => {
      const body = model.root.body;
      const start =
        model.mathfield.options.experimentalRowContinuation &&
        body?.length === 2 &&
        body[1] instanceof ArrayAtom
          ? body[1].missingFirstOperand
          : undefined;
      const position = start ? model.offsetOf(start) : 0;
      if (model.selectionIsCollapsed && model.position === position) {
        model.announce('plonk');
        return false;
      }

      model.position = position;
      model.mathfield.stopCoalescingUndo();
      return true;
    },
    moveToMathfieldEnd: (model: _Model): boolean => {
      if (model.selectionIsCollapsed && model.position === model.lastOffset) {
        model.announce('plonk');
        return false;
      }

      model.position = model.lastOffset;
      model.mathfield.stopCoalescingUndo();
      return true;
    },
    moveToSuperscript,
    moveToSubscript,
  },
  { target: 'model', changeSelection: true }
);

register(
  {
    moveToNextPlaceholder: (model) => leap(model, 'forward'),
    moveToPreviousPlaceholder: (model) => leap(model, 'backward'),
  },
  { target: 'model', changeSelection: true, audioFeedback: 'return' }
);

function findSibling(
  model: _Model,
  atom: Atom,
  pred: (x: Atom) => boolean,
  dir: 'forward' | 'backward'
): Atom | null {
  if (dir === 'forward') {
    let result = atom.rightSibling;
    while (result && !pred(result)) result = result.rightSibling;
    return result;
  }
  let result = atom.leftSibling;
  while (result && !pred(result)) result = result.leftSibling;
  return result;
}
