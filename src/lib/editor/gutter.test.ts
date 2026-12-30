import { EditorState } from "@codemirror/state";
import { expect, test } from "vitest";
import { diffGutter, markedLines, setBase } from "./gutter";

function edited(base: string | null, doc: string) {
  return EditorState.create({ doc, extensions: diffGutter }).update({ effects: setBase.of(base) }).state;
}

test("marks added, changed and deleted lines against the base", () => {
  const base = "one\ntwo\nthree\nfour\nfive\nsix\n";

  expect(markedLines(edited(base, base))).toEqual([]);
  expect(markedLines(edited(base, "one\nnew\ntwo\nthree\nfour\nfive\nsix\n"))).toEqual([[2, "added"]]);
  expect(markedLines(edited(base, "one\ntwo\n3\nfour\nfive\nsix\n"))).toEqual([[3, "changed"]]);
  expect(markedLines(edited(base, "one\ntwo\nfour\nfive\nsix\n"))).toEqual([[3, "deleted"]]);
});

test("marks lines deleted at the end below the last line", () => {
  expect(markedLines(edited("one\ntwo", "one"))).toEqual([[1, "changed"]]);
  expect(markedLines(edited("one\ntwo\n", "one\n"))).toEqual([[2, "deleted"]]);
});

test("follows typing, and marks nothing without a base", () => {
  const state = edited("one\n", "one\n");

  expect(markedLines(state.update({ changes: { from: 4, insert: "two\n" } }).state)).toEqual([[2, "added"]]);
  expect(markedLines(edited(null, "one\n"))).toEqual([]);
});
