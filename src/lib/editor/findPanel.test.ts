import { SearchQuery } from "@codemirror/search";
import { EditorSelection, EditorState } from "@codemirror/state";
import { expect, test } from "vitest";
import { matchCount } from "./findPanel";

const count = (doc: string, search: string, selection?: EditorSelection, regexp = false) =>
  matchCount(EditorState.create({ doc, selection }), new SearchQuery({ search, regexp }));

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
