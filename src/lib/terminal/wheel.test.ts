import { describe, expect, it } from "vitest";
import { lineCounter } from "./wheel";

describe("lineCounter", () => {
  it("counts a line per line height travelled, in either direction", () => {
    const count = lineCounter();
    expect(count(48, 16)).toBe(3);
    expect(count(-32, 16)).toBe(-2);
  });

  it("carries what is short of a line to the next event", () => {
    const count = lineCounter();
    expect([count(6, 16), count(6, 16), count(6, 16)]).toEqual([0, 0, 1]);
  });

  it("counts nothing while the terminal has no height, and counts again after", () => {
    const count = lineCounter();
    expect(count(48, 0)).toBe(0);
    expect(count(48, 16)).toBe(3);
  });
});
