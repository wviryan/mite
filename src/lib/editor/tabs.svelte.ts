import type { EditorState, StateEffect, Text } from "@codemirror/state";
import { renamedPath } from "../tree/entry";
import { setBase } from "./gutter";

/** An open file: its editor state (text, cursor, undo history) and the text last read from or written to disk,
 *  null once the file is gone from disk. `reveal` asks the editor to scroll the cursor into view. A `deleted` tab
 *  holds the committed text of a deleted file: it never changes and is never unsaved. */
export type Tab = { path: string; state: EditorState; saved: Text | null; reveal?: boolean; deleted?: boolean };

/** Open editor tabs; each keeps its own EditorState so undo history and cursor survive tab switches. */
export class Tabs {
  list = $state<Tab[]>([]);
  activePath = $state<string | null>(null);

  get active(): Tab | undefined {
    return this.find(this.activePath);
  }

  /** Focuses the tab for `path`; false when it isn't open. */
  focus(path: string): boolean {
    if (!this.find(path)) return false;
    this.activePath = path;
    return true;
  }

  /** Focuses the tab for `path`, adding it with `state` when it isn't open yet. */
  open(path: string, state: EditorState, deleted = false) {
    if (!this.find(path)) this.list.push({ path, state, saved: state.doc, deleted });
    this.activePath = path;
  }

  /** Closes the tab for `path`; closing the active one focuses its right neighbour, else its left one. */
  close(path: string) {
    const index = this.list.findIndex((tab) => tab.path === path);
    if (index < 0) return;
    this.list.splice(index, 1);
    if (this.activePath === path) this.activePath = (this.list[index] ?? this.list[index - 1])?.path ?? null;
  }

  /** Follows a rename of the file or folder `from` to `to`. A clean tab already at a new path gives way; one with
   *  unsaved edits stays, and the renamed file's tab keeps its old path. Deleted files' tabs stay where they were. */
  renamed(from: string, to: string) {
    for (const tab of this.list.filter((tab) => !tab.deleted)) {
      const path = renamedPath(tab.path, from, to);
      const there = this.find(path);
      if (path === tab.path || (there && isDirty(there))) continue;
      const focused = this.activePath === tab.path || this.activePath === path;
      if (there) this.close(there.path);
      tab.path = path;
      if (focused) this.activePath = path;
    }
  }

  /** Moves the cursor of the tab for `path` to the start of the 1-based `line`, or of the last line if it is gone. */
  reveal(path: string, line: number) {
    const doc = this.find(path)?.state.doc;
    if (doc) this.moveCursor(path, doc.line(Math.min(line, doc.lines)).from);
  }

  /** Moves the cursor of the tab for `path` to `offset`, or to the end of its text when that is shorter. */
  moveCursor(path: string, offset: number) {
    const tab = this.find(path);
    if (!tab) return;
    tab.state = tab.state.update({ selection: { anchor: Math.min(offset, tab.state.doc.length) } }).state;
    tab.reveal = true;
  }

  update(path: string, state: EditorState) {
    const tab = this.find(path);
    if (tab) tab.state = state;
  }

  markSaved(path: string, doc: Text) {
    const tab = this.find(path);
    if (tab) tab.saved = doc;
  }

  /** Takes `text`, read from disk after an outside change: unchanged or equal to the tab's text, it is only noted;
   *  a clean tab takes it; a tab with other unsaved edits keeps them and reports "conflict". */
  reload(path: string, text: string): "conflict" | undefined {
    const tab = this.find(path);
    if (!tab) return;
    const disk = tab.state.toText(text);
    if (tab.saved?.eq(disk)) return;
    if (tab.state.doc.eq(disk)) tab.saved = tab.state.doc;
    else if (isDirty(tab)) return "conflict";
    else this.replace(path, text);
  }

  /** Turns the tab's text into `text` as one undoable change, so the cursor moves with the text. */
  edit(path: string, text: string) {
    const tab = this.find(path);
    if (!tab || tab.deleted) return;
    const next = tab.state.toText(text).toString(); // line breaks as the editor spells them
    tab.state = tab.state.update({ changes: changeTo(tab.state.doc.toString(), next) }).state;
  }

  /** Takes `text` from disk as an edit that leaves the tab saved. */
  replace(path: string, text: string) {
    this.edit(path, text);
    const tab = this.find(path);
    if (tab) tab.saved = tab.state.doc;
  }

  /** Gives the tab the committed text its gutter marks compare against; null for none. */
  setBase(path: string, base: string | null) {
    const tab = this.find(path);
    if (tab) tab.state = tab.state.update({ effects: setBase.of(base) }).state;
  }

  /** Applies a configuration change to every tab. */
  configure(effects: StateEffect<unknown>) {
    for (const tab of this.list) tab.state = tab.state.update({ effects }).state;
  }

  /** Notes that the tab's file is gone from disk, so the tab counts as unsaved. */
  markGone(path: string) {
    const tab = this.find(path);
    if (tab) tab.saved = null;
  }

  private find(path: string | null): Tab | undefined {
    return this.list.find((tab) => tab.path === path);
  }
}

export function isDirty(tab: Tab): boolean {
  return !tab.deleted && (!tab.saved || !tab.state.doc.eq(tab.saved));
}

/** The single change turning `from` into `to`: only the span between their common start and end. */
function changeTo(from: string, to: string) {
  let start = 0;
  while (start < from.length && start < to.length && from[start] === to[start]) start++;
  let end = 0;
  while (end < from.length - start && end < to.length - start && from.at(-1 - end) === to.at(-1 - end)) end++;
  return { from: start, to: from.length - end, insert: to.slice(start, to.length - end) };
}

export function dirtyTabs(tabs: Tab[]): Tab[] {
  return tabs.filter(isDirty);
}
