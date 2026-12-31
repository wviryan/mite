import { history, undo, undoDepth } from "@codemirror/commands";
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

test("a disk change equal to the last saved text, like mite's own save, changes nothing", () => {
  const tabs = new Tabs();
  tabs.open("/a", state("one"));
  const before = tabs.active!.state;

  expect(tabs.reload("/a", "one")).toBeUndefined();

  expect(tabs.active!.state).toBe(before);
});

test("a clean tab takes the disk text, keeping the cursor and undo history", () => {
  const tabs = new Tabs();
  tabs.open("/a", EditorState.create({ doc: "one two", extensions: history() }));
  const typed = tabs.active!.state.update({ changes: { from: 7, insert: "!" }, selection: { anchor: 4 } }).state;
  tabs.update("/a", typed);
  tabs.markSaved("/a", typed.doc);

  expect(tabs.reload("/a", "zero one two!")).toBeUndefined();

  const tab = tabs.active!;
  expect(tab.state.doc.toString()).toBe("zero one two!");
  expect(tab.state.selection.main.head).toBe(9);
  expect(isDirty(tab)).toBe(false);
  expect(undoDepth(tab.state)).toBe(2);
});

test("a dirty tab reports a conflict and keeps its edits until replaced", () => {
  const tabs = new Tabs();
  tabs.open("/a", state("one"));
  tabs.update("/a", state("mine"));

  expect(tabs.reload("/a", "theirs")).toBe("conflict");
  expect(tabs.active!.state.doc.toString()).toBe("mine");

  tabs.replace("/a", "theirs");
  expect(tabs.active!.state.doc.toString()).toBe("theirs");
  expect(isDirty(tabs.active!)).toBe(false);
});

test("a tab whose file is gone from disk is dirty", () => {
  const tabs = new Tabs();
  tabs.open("/a", state(""));

  tabs.markGone("/a");

  expect(isDirty(tabs.active!)).toBe(true);
});

test("revealing a line moves the tab's cursor to its start, clamped to the last line", () => {
  const tabs = new Tabs();
  tabs.open("/a", EditorState.create({ doc: "one\ntwo\nthree" }));

  tabs.reveal("/a", 2);
  expect(tabs.active!.state.selection.main.head).toBe(4);
  expect(tabs.active!.reveal).toBe(true);

  tabs.reveal("/a", 9);
  expect(tabs.active!.state.selection.main.head).toBe(8);
});

test("an edit leaves the tab unsaved, and one undo brings the old text back", () => {
  const tabs = new Tabs();
  tabs.open("/a", EditorState.create({ doc: "old, old", extensions: history() }));

  tabs.edit("/a", "new, new");
  const tab = tabs.active!;
  expect(tab.state.doc.toString()).toBe("new, new");
  expect(isDirty(tab)).toBe(true);

  undo({ state: tab.state, dispatch: (transaction) => tabs.update("/a", transaction.state) });
  expect(tab.state.doc.toString()).toBe("old, old");
});

test("a deleted file's tab is never dirty and never changes", () => {
  const tabs = new Tabs();
  tabs.open("/a", state("committed"), true);

  tabs.markGone("/a");
  tabs.edit("/a", "replaced");

  expect(isDirty(tabs.active!)).toBe(false);
  expect(tabs.active?.state.doc.toString()).toBe("committed");
});

test("a renamed file's tab moves to the new path, keeping its unsaved text and focus", () => {
  const tabs = new Tabs();
  tabs.open("/d/a", state("one"));
  tabs.update("/d/a", state("mine"));

  tabs.renamed("/d/a", "/d/b");

  expect(tabs.active?.path).toBe("/d/b");
  expect(tabs.active?.state.doc.toString()).toBe("mine");
  expect(isDirty(tabs.active!)).toBe(true);
});

test("renaming a folder moves the tabs under it, but not a deleted file's or a namesake prefix's", () => {
  const tabs = new Tabs();
  tabs.open("/a/x", state(""));
  tabs.open("/a/gone", state(""), true);
  tabs.open("/ab", state(""));

  tabs.renamed("/a", "/z");

  expect(tabs.list.map((t) => t.path)).toEqual(["/z/x", "/a/gone", "/ab"]);
});

test("a tab already at the new path gives way, unless it has unsaved edits", () => {
  const tabs = new Tabs();
  for (const path of ["/a", "/b", "/c", "/d"]) tabs.open(path, state(path));
  tabs.update("/d", state("unsaved"));

  tabs.renamed("/a", "/b");
  tabs.renamed("/c", "/d");

  expect(tabs.list.map((t) => [t.path, t.state.doc.toString()])).toEqual([
    ["/b", "/a"],
    ["/c", "/c"],
    ["/d", "unsaved"],
  ]);
});
