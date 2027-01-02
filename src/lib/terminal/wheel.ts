/** Turns a trackpad's pixel travel into whole lines, carrying what is left over to the next event. */
export function lineCounter() {
  let rest = 0;
  return (pixels: number, lineHeight: number): number => {
    rest += pixels / lineHeight;
    const lines = Math.trunc(rest);
    rest -= lines;
    return lines;
  };
}
