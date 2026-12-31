import { expect, test } from "vitest";
import { edgeStep } from "./scroll";

test("a drag scrolls only near the tree's top and bottom edges, towards that edge", () => {
  const steps = [99, 100, 123, 124, 300, 476, 477, 500, 501].map((y) => Math.sign(edgeStep(y, 100, 500)));

  expect(steps).toEqual([0, -1, -1, 0, 0, 0, 1, 1, 0]);
});
