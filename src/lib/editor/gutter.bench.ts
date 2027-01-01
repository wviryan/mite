import { EditorState } from "@codemirror/state";
import { test } from "vitest";
import { time } from "../bench";
import { diffGutter, setBase } from "./gutter";

// Just under the size past which files aren't compared, with every 50th line changed.
const lines = Array.from({ length: 20_000 }, (_, i) => `const value${i} = compute(${i});`);
const base = lines.join("\n");
const doc = lines.map((line, i) => (i % 50 ? line : `${line} // changed`)).join("\n");
const unmarked = EditorState.create({ doc, extensions: diffGutter });
const marked = unmarked.update({ effects: setBase.of(base) }).state;

test("gutter marks", async (context) => {
  await time(context, "gutter marks", () => unmarked.update({ effects: setBase.of(base) }).state);
});

test("gutter key", async (context) => {
  await time(context, "gutter key", () => marked.update({ changes: { from: doc.length / 2, insert: "x" } }).state);
});
