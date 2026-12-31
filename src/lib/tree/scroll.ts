/** How close, in px, to the tree's top or bottom a drag scrolls it. */
const band = 24;
/** How far, in px, one frame scrolls. */
const speed = 6;

/** How far to scroll this frame for a drag at height `y` over a tree spanning `top` to `bottom`. */
export function edgeStep(y: number, top: number, bottom: number): number {
  if (y < top || y > bottom) return 0;
  if (y < top + band) return -speed;
  return y > bottom - band ? speed : 0;
}

/** The height, in px, of every tree row. */
export const rowHeight = 26;
/** How many rows beyond each edge of the view are rendered too, so a scroll doesn't show a gap. */
const overscan = 20;

/** The indices, ascending, of the rows to render out of `count`: those in view of a tree `height` px tall scrolled
 *  to `scrollTop`, a margin around them, and the `pinned` ones wherever they are (-1 is none). */
export function renderedRows(count: number, scrollTop: number, height: number, pinned: number[]): number[] {
  const inView = Math.ceil(height / rowHeight);
  // A tree that just got shorter still holds the old scroll position until the browser reports the new one.
  const top = Math.max(0, Math.min(Math.floor(scrollTop / rowHeight), count - inView));
  const indices = new Set(pinned.filter((index) => index >= 0));
  for (let i = Math.max(0, top - overscan); i < Math.min(count, top + inView + overscan); i++) indices.add(i);
  return [...indices].sort((a, b) => a - b);
}
