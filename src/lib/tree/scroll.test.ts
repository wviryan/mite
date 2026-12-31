import { expect, test } from "vitest";
import { edgeStep, renderedRows, rowHeight } from "./scroll";

test("a drag scrolls only near the tree's top and bottom edges, towards that edge", () => {
  const steps = [99, 100, 123, 124, 300, 476, 477, 500, 501].map((y) => Math.sign(edgeStep(y, 100, 500)));

  expect(steps).toEqual([0, -1, -1, 0, 0, 0, 1, 1, 0]);
});

test("only the rows in view, a margin around them and the pinned rows are rendered", () => {
  const rows = renderedRows(1000, 100 * rowHeight, 20 * rowHeight, [5, 900, 110, -1]);

  expect(rows).toEqual([5, ...range(80, 140), 900]);
});

test("a scroll position left beyond a shortened tree still renders its last rows", () => {
  expect(renderedRows(30, 1000 * rowHeight, 20 * rowHeight, [])).toEqual(range(0, 30));
});

const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => from + i);
