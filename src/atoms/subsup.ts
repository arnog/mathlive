import type { Style } from '../public/core-types';

import { Atom, NAMED_BRANCHES } from '../core/atom-class';
import { Box } from '../core/box';
import { Context } from '../core/context';
import type { ToLatexOptions } from 'core/types';

export class SubsupAtom extends Atom {
  constructor(options?: { style?: Style }) {
    super({ type: 'subsup', style: options?.style });
    this.subsupPlacement = 'auto';
  }

  get children(): readonly Atom[] {
    if (!this._children) {
      const result: Atom[] = [];

      const sub = this.branch('subscript');
      if (sub) {
        for (const x of sub) {
          result.push(...x.children);
          result.push(x);
        }
      }
      const sup = this.branch('superscript');
      if (sup) {
        for (const x of sup) {
          result.push(...x.children);
          result.push(x);
        }
      }
      this._children = result;
    }
    return this._children;
  }

  static fromJson(json: { [key: string]: any }): SubsupAtom {
    const result = new SubsupAtom(json as any);
    for (const branch of NAMED_BRANCHES)
      if (json[branch]) result.setChildren(json[branch], branch);

    return result;
  }

  render(context: Context): Box {
    // The box type of a `subsup` atom is 'supsub' as it doesn't
    // have any special INTER_BOX_SPACING with its attached atom (previous box)

    const leftSibling = this.leftSibling;
    let base = context.getScriptMetrics(leftSibling);
    if (!base) {
      // At a style boundary, measure once in the script's own context.
      // Outer scripts can revisit this subtree during the same layout.
      const phantomCtx = new Context({ parent: context, isPhantom: true });
      base = context.setScriptMetrics(
        leftSibling,
        leftSibling.render(phantomCtx)
      );
    }
    const phantom = new Box(null);
    phantom.height = base.height;
    phantom.depth = base.depth;
    // > subscripts and superscripts merely get attached to atoms without
    // > changing the atomic type. -- TeXBook p. 171
    return this.attachSupsub(context, {
      base: phantom,
      isCharacterBox: leftSibling.isCharacterBox(),
      // Set to 'ignore' so that it is ignored during inter-box spacing
      // adjustment.
      type: 'ignore',
    });
  }

  _serialize(options: ToLatexOptions): string {
    return this.supsubToLatex(options);
  }
}
