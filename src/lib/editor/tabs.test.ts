import { EditorState } from "@codemirror/state";
import { expect, test } from "vitest";
import { dirtyTabs, isDirty, Tabs } from "./tabs.svelte";

const state = (doc: string) => EditorState.create({ doc });

test("opening a path twice keeps one tab and focuses it", () => {
  const tabs = new Tabs();
  tabs.open("/a", state("a"));
  tabs.open("/b", state("b"));

  tabs.open("/a", state("other"));

  expect(tabs.list.map((t) => t.path)).toEqual(["/a", "/b"]);
  expect(tabs.active?.path).toBe("/a");
  expect(tabs.active?.state.doc.toString()).toBe("a");
});

test("closing the active tab focuses its right neighbour, else its left one", () => {
  const tabs = new Tabs();
  for (const path of ["/a", "/b", "/c"]) tabs.open(path, state(""));
  tabs.focus("/b");

  tabs.close("/b");
  expect(tabs.active?.path).toBe("/c");

  tabs.close("/c");
  expect(tabs.active?.path).toBe("/a");

  tabs.close("/a");
  expect(tabs.active).toBeUndefined();
});

test("closing another tab keeps the active one", () => {
  const tabs = new Tabs();
  tabs.open("/a", state(""));
  tabs.open("/b", state(""));

  tabs.close("/a");

  expect(tabs.active?.path).toBe("/b");
});

test("a tab is dirty while its text differs from the last saved text", () => {
  const tabs = new Tabs();
  tabs.open("/a", state("one"));
  const tab = tabs.active!;
  const edited = tab.state.update({ changes: { from: 3, insert: "!" } }).state;

  tabs.update("/a", edited);
  expect(isDirty(tab)).toBe(true);

  tabs.update("/a", state("one"));
  expect(isDirty(tab)).toBe(false);

  tabs.update("/a", edited);
  tabs.markSaved("/a", edited.doc);
  expect(isDirty(tab)).toBe(false);
});

test("dirtyTabs lists only the tabs with unsaved edits, in tab order", () => {
  const tabs = new Tabs();
  for (const path of ["/a", "/b", "/c"]) tabs.open(path, state("x"));
  for (const path of ["/c", "/a"]) tabs.update(path, state("edited"));

  expect(dirtyTabs(tabs.list).map((t) => t.path)).toEqual(["/a", "/c"]);
});
