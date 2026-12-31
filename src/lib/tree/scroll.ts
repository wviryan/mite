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
