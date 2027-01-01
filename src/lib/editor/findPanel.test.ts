import { SearchQuery } from "@codemirror/search";
import { EditorSelection, EditorState } from "@codemirror/state";
import { expect, test } from "vitest";
import { countLabel, findMatches, matchAt } from "./findPanel";

function count(doc: string, search: string, selection?: EditorSelection, regexp = false) {
  const state = EditorState.create({ doc, selection });
  const { ranges, capped } = findMatches(state, new SearchQuery({ search, regexp }));
  return { index: matchAt(ranges, state.selection.main), total: ranges.length, capped };
}

test("counts the matches and finds the one holding the selection", () => {
  const doc = "ab ab ab";

  expect(count(doc, "ab", EditorSelection.single(3, 5))).toEqual({ index: 2, total: 3, capped: false });
  expect(count(doc, "ab", EditorSelection.single(1, 4))).toEqual({ index: null, total: 3, capped: false });
});

test("stops counting at 1000", () => {
  expect(count("a".repeat(1000), "a")).toMatchObject({ total: 1000, capped: false });
  expect(count("a".repeat(1001), "a")).toMatchObject({ total: 1000, capped: true });
});

test("counts nothing for an empty or invalid query", () => {
  expect(count("ab", "")).toEqual({ index: null, total: 0, capped: false });
  expect(count("a(b", "(", undefined, true)).toEqual({ index: null, total: 0, capped: false });
});

test("labels the count with the current match when there is one", () => {
  expect(countLabel("", null, 0)).toBe("");
  expect(countLabel("ab", null, 0)).toBe("No results");
  expect(countLabel("ab", null, 1)).toBe("1 match");
  expect(countLabel("ab", null, 1000, true)).toBe("1000+ matches");
  expect(countLabel("ab", 2, 3)).toBe("2 of 3");
});
