import { expect, test } from "vitest";
import { rank } from "./fuzzy";

test("a match in the file name beats one in the folder names", () => {
  expect(rank("tree", ["tree/a.ts", "lib/filetree.ts"])).toEqual(["lib/filetree.ts", "tree/a.ts"]);
});

test("paths without the query's letters in order are left out, whatever their case", () => {
  expect(rank("AB", ["a/b.ts", "ba.ts", "c.ts"])).toEqual(["a/b.ts"]);
});

test("letters in a row beat scattered ones", () => {
  expect(rank("abc", ["xaxbxc", "xxxabc"])).toEqual(["xxxabc", "xaxbxc"]);
});

test("a name typed with its extension's first letter beats a shorter look-alike", () => {
  const paths = [
    "src/lib/editor/TabBar.svelte",
    "src/lib/terminal/TerminalTabs.svelte",
    "src/lib/editor/tabs.svelte.ts",
  ];

  expect(rank("tabsv", paths)[0]).toBe("src/lib/editor/tabs.svelte.ts");
});

test("an empty query keeps the given order, and results are capped at 200", () => {
  const paths = Array.from({ length: 201 }, (_, i) => `${201 - i}.ts`);

  expect(rank("", paths)).toEqual(paths.slice(0, 200));
});

test("a query that grows, shrinks or changes is matched against the right paths", () => {
  const paths = ["ab.ts", "a.ts", "b.ts"];
  const typed = ["a", "ab", "a", "b"].map((query) => rank(query, paths));

  expect(typed).toEqual([["a.ts", "ab.ts"], ["ab.ts"], ["a.ts", "ab.ts"], ["b.ts", "ab.ts"]]);
});

test("past 200 matches the best are kept, equals in the given order", () => {
  const far = Array.from({ length: 200 }, (_, i) => `x/${900 - i}/a`);

  expect(rank("a", [...far, "a"])).toEqual(["a", ...far.slice(0, 199)]);
});
