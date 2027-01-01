import { EditorState, type TransactionSpec } from "@codemirror/state";
import { test } from "vitest";
import { time } from "../bench";
import { editorSetup } from "./setup";
import { lineEnding, Tabs } from "./tabs.svelte";

const text = "const value = compute(input, options); // one line\n".repeat(220_000);
const opened = () => EditorState.create({ doc: text, extensions: editorSetup });

/** Applies `count` changes to an open tab one by one, as typing does. */
function change(count: number, spec: (at: number) => TransactionSpec) {
  const tabs = new Tabs();
  tabs.open("/a/big.ts", opened());
  for (let i = 0; i < count; i++) {
    const { state } = tabs.active!;
    tabs.update("/a/big.ts", state.update(spec((i * 7919) % (state.doc.length - 1))).state);
  }
}

test("open", async (context) => {
  await time(context, "open 11 MB", () => {
    new Tabs().open("/a/big.ts", opened(), false, false, lineEnding(text));
  });
});

test("edits", async (context) => {
  await time(context, "2000 edits in 11 MB", () =>
    change(2000, (from) => ({ changes: { from, insert: "x" }, userEvent: "input.type" })),
  );
});

test("deletes", async (context) => {
  await time(context, "500 deletes in 11 MB", () =>
    change(500, (from) => ({ changes: { from, to: from + 1 }, userEvent: "delete.backward" })),
  );
});
