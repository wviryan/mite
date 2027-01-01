import { EditorState } from "@codemirror/state";
import { expect, test } from "vitest";
import { hangingIndents } from "./wrap";

function indents(doc: string, tabSize = 2) {
  const state = EditorState.create({ doc, extensions: EditorState.tabSize.of(tabSize) });
  const found: [number, string][] = [];
  for (const marks = hangingIndents(state, [{ from: 0, to: doc.length }]).iter(); marks.value; marks.next()) {
    found.push([state.doc.lineAt(marks.from).number, marks.value.spec.attributes.style]);
  }
  return found;
}

const style = (columns: number) => `text-indent: -${columns}ch; padding-left: calc(6px + ${columns}ch)`;

test("indents wrapped rows under each line's leading whitespace", () => {
  expect(indents("a\n   b\n\n- c")).toEqual([[2, style(3)]]);
});

test("counts tabs by the tab width", () => {
  expect(indents("\t\ta\n  \tb", 4)).toEqual([
    [1, style(8)],
    [2, style(4)],
  ]);
});
