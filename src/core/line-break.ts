import { Box } from './box';

/**
 * Following TeX, a line can be broken after a binary operator or a relation,
 * as long as it is at the top level of the formula, i.e. not inside a
 * fraction, a radical or a delimited group.
 *                                                        -- TeXBook, p. 173
 *
 * CSS only offers a break opportunity between two atomic inline boxes, so the
 * boxes of the top-level row are grouped in `ML__nobreak` segments: the
 * browser can break a line between two segments, but not inside one.
 */
export function applyLineBreaks(root: Box): Box {
  if (!root.children) return root;

  const segments: Box[][] = [];
  let segment: Box[] = [];
  let afterOperator = false;

  // A segment ends after the space following an operator, so that the next
  // line starts flush with its operand
  const endsSegment = (box: Box): boolean => {
    const result = box.type === 'skip' && afterOperator;
    afterOperator = box.type === 'bin' || box.type === 'rel';
    return result;
  };

  const endSegment = () => {
    if (segment.length > 0) segments.push(segment);
    segment = [];
  };

  for (const box of root.children) {
    if (box.type !== 'lift' || !box.children) {
      segment.push(box);
      if (endsSegment(box)) endSegment();
      continue;
    }

    // The children of the root are runs of boxes sharing the same style.
    // A run that spans several segments is repeated in each of them.
    let run: Box[] = [];
    for (const child of box.children) {
      run.push(child);
      if (endsSegment(child)) {
        segment.push(withChildren(box, run));
        endSegment();
        run = [];
      }
    }
    if (run.length > 0) segment.push(withChildren(box, run));
  }
  endSegment();

  root.children = segments.map(
    (boxes) => new Box(boxes, { classes: 'ML__nobreak' })
  );
  return root;
}

/** A copy of `box` with only some of its children */
function withChildren(box: Box, children: Box[]): Box {
  if (children.length === box.children!.length) return box;
  const result: Box = Object.assign(Object.create(Box.prototype), box, {
    children,
  });
  for (const child of children) child.parent = result;
  return result;
}
