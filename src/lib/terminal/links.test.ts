import { expect, test } from "vitest";
import { findPathLinks, resolvePath, wrappedText } from "./links";

const found = (text: string) => findPathLinks(text).map(({ path, line, column }) => [path, line, column]);

test("finds paths with their line and column, without the punctuation around them", () => {
  expect(found("at src/App.svelte:99.")).toEqual([
    ["at", undefined, undefined],
    ["src/App.svelte", 99, undefined],
  ]);
  expect(found("Update(/a/b.rs:10:5), `../c.ts`: x")).toEqual([
    ["Update", undefined, undefined],
    ["/a/b.rs", 10, 5],
    ["../c.ts", undefined, undefined],
    ["x", undefined, undefined],
  ]);
});

test("a link covers the path and its position, and URLs are left to the web links", () => {
  expect(findPathLinks("https://x.dev/a.ts (a.ts:3:1:)")).toEqual([
    { start: 20, end: 28, path: "a.ts", line: 3, column: 1 },
  ]);
});

test("a relative path starts in the terminal's folder, an absolute one stays", () => {
  expect(resolvePath("/w/app", "./src/a.ts")).toBe("/w/app/src/a.ts");
  expect(resolvePath("/w/app", "../lib/a.ts")).toBe("/w/lib/a.ts");
  expect(resolvePath("/w/app", "/etc/hosts")).toBe("/etc/hosts");
});

test("a wrapped line reads as one, each character keeping its cell", () => {
  // Four columns: "a 界" (the wide character takes two cells) wraps into "b.ts".
  const row = (cells: [string, number][], isWrapped: boolean) => ({
    isWrapped,
    length: cells.length,
    getCell: (x: number) => ({ getChars: () => cells[x][0], getWidth: () => cells[x][1] }),
  });
  const rows = [
    row(
      [
        ["a", 1],
        ["", 1],
        ["界", 2],
        ["", 0],
      ],
      false,
    ),
    row(
      [
        ["b", 1],
        [".", 1],
        ["t", 1],
        ["s", 1],
      ],
      true,
    ),
  ];

  const { text, cells } = wrappedText((y) => rows[y], 1);

  expect(text).toBe("a 界b.ts");
  expect(cells[2]).toEqual({ x: 3, y: 1, width: 2 });
  expect(cells[3]).toEqual({ x: 1, y: 2, width: 1 });
});
