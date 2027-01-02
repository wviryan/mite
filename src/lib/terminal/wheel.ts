/** Turns a trackpad's pixel travel into whole lines, carrying what is left over to the next event. A line height
 * that is not a positive number counts nothing. */
export function lineCounter() {
  let rest = 0;
  return (pixels: number, lineHeight: number): number => {
    if (!(lineHeight > 0 && Number.isFinite(lineHeight))) return 0;
    rest += pixels / lineHeight;
    const lines = Math.trunc(rest);
    rest -= lines;
    return lines;
  };
}
