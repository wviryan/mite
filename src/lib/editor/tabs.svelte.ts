import type { EditorState, StateEffect, Text } from "@codemirror/state";
import { renamedPath } from "../workspace/paths";
import { setBase, setLines } from "./gutter";
import { languageFor } from "./language";
import { isSvg, mediaKind, type MediaKind } from "./media";

/** An open file: its editor state (text, cursor, undo history) and the text last read from or written to disk,
 *  null once the file is gone from disk. `reveal` asks the editor to scroll the cursor into view. A `deleted` tab
 *  holds the committed text of a deleted file: it never changes and is never unsaved. The next preview tab replaces
 *  a `preview` one, so an edit or save, which gives it something to lose, ends the preview. The editor text breaks
 *  lines with "\n" alone; `eol` is the file's own line ending, written back on save. A `stale` tab's file couldn't
 *  be reread after a change on disk, so saving it may overwrite newer text. A `reading` tab shows its Markdown or SVG
 *  rendered in place of the editor; an SVG tab opens so. A `media` tab shows or plays its file itself, or a placeholder for a
 *  `binary` one, as a deleted media file's tab is: its state stays empty and read-only, so it is never
 *  unsaved, and `version` counts the file's changes on disk, seen as a new `stamp` (size and modification time). */
export type Tab = {
  path: string;
  state: EditorState;
  saved: Text | null;
  reveal?: boolean;
  deleted?: boolean;
  preview?: boolean;
  stale?: boolean;
  reading?: boolean;
  media?: MediaKind | "binary";
  version?: number;
  stamp?: string;
  eol: LineEnding;
};

export type LineEnding = "\n" | "\r\n";

/** The ending most lines of `text` have, so saving rewrites as few lines as possible. */
export function lineEnding(text: string): LineEnding {
  const breaks = text.split("\n").length - 1;
  const crlf = text.split("\r\n").length - 1;
  return crlf * 2 > breaks ? "\r\n" : "\n";
}

/** Open editor tabs; each keeps its own EditorState so undo history and cursor survive tab switches. */
export class Tabs {
  list = $state<Tab[]>([]);
  activePath = $state<string | null>(null);
  /** Files picked so far; a load overtaken by a later pick doesn't take the focus. */
  picks = 0;

  get active(): Tab | undefined {
    return this.find(this.activePath);
  }

  /** Focuses the tab for `path`; false when it isn't open. */
  focus(path: string): boolean {
    if (!this.find(path)) return false;
    this.picks++;
    this.activePath = path;
    return true;
  }

  /** Focuses the tab for `path`, adding it with `state` when it isn't open yet; a new preview tab takes the old
   *  one's place, and a new SVG tab opens rendered. Opening an open preview tab without `preview` keeps it. */
  open(
    path: string,
    state: EditorState,
    deleted = false,
    preview = false,
    eol: LineEnding = "\n",
    media?: Tab["media"],
  ) {
    if (!this.find(path)) {
      const tab = { path, state, saved: state.doc, deleted, preview, eol, media, reading: isSvg(path) };
      const old = preview ? this.list.findIndex((tab) => tab.preview) : -1;
      if (old < 0) this.list.push(tab);
      else this.list[old] = tab;
    } else if (!preview) this.keep(path);
    this.activePath = path;
  }

  /** Switches the active tab between editor and reading view; false when it isn't a Markdown or SVG file. */
  toggleReading(): boolean {
    const tab = this.active;
    if (!tab || tab.media || !readable(tab.path)) return false;
    tab.reading = !tab.reading;
    return true;
  }

  /** Notes the `stamp` of a media tab's file; one that differs from an earlier one means the file changed on disk. */
  setStamp(path: string, stamp: string) {
    const tab = this.find(path);
    if (!tab || tab.stamp === stamp) return;
    if (tab.stamp !== undefined) tab.version = (tab.version ?? 0) + 1;
    tab.stamp = stamp;
  }

  keep(path: string) {
    const tab = this.find(path);
    if (tab) tab.preview = false;
  }

  /** Closes the tab for `path`; closing the active one focuses its right neighbour, else its left one. */
  close(path: string) {
    const index = this.list.findIndex((tab) => tab.path === path);
    if (index < 0) return;
    this.list.splice(index, 1);
    if (this.activePath === path) this.activePath = (this.list[index] ?? this.list[index - 1])?.path ?? null;
  }

  /** Follows a rename of the file or folder `from` to `to`. A clean tab already at a new path gives way; one with
   *  unsaved edits stays, and the renamed file's tab keeps its old path. Deleted files' tabs stay where they were.
   *  A file renamed to another type takes that type's view: a media file without a media extension gets the binary
   *  placeholder, and a text file renamed to another readable type opens as an SVG tab does. */
  renamed(from: string, to: string) {
    for (const tab of this.list.filter((tab) => !tab.deleted)) {
      const path = renamedPath(tab.path, from, to);
      const there = this.find(path);
      if (path === tab.path || (there && isDirty(there))) continue;
      const focused = this.activePath === tab.path || this.activePath === path;
      if (there) this.close(there.path);
      if (tab.media) tab.media = mediaKind(path) ?? "binary";
      else if (readable(path) !== readable(tab.path)) tab.reading = isSvg(path);
      tab.path = path;
      if (focused) this.activePath = path;
    }
  }

  /** Moves the cursor of the tab for `path` to the 1-based `line` and `column`, clamped to the last line and the
   *  line's end. */
  reveal(path: string, line: number, column = 1) {
    const doc = this.find(path)?.state.doc;
    if (!doc) return;
    const { from, to } = doc.line(Math.max(1, Math.min(line, doc.lines)));
    this.moveCursor(path, Math.min(from + Math.max(column - 1, 0), to));
  }

  /** Moves the cursor of the tab for `path` to `offset`, or to the end of its text when that is shorter. */
  moveCursor(path: string, offset: number) {
    const tab = this.find(path);
    if (!tab) return;
    tab.state = tab.state.update({ selection: { anchor: Math.min(offset, tab.state.doc.length) } }).state;
    tab.reveal = true;
    tab.reading = false;
  }

  update(path: string, state: EditorState) {
    const tab = this.find(path);
    if (!tab) return;
    if (!state.doc.eq(tab.state.doc)) tab.preview = false;
    tab.state = state;
  }

  markSaved(path: string, doc: Text) {
    const tab = this.find(path);
    if (!tab) return;
    tab.saved = doc;
    tab.preview = false;
    tab.stale = false;
  }

  /** Takes `text`, read from disk after an outside change: unchanged or equal to the tab's text, it is only noted;
   *  a clean tab takes it; a tab with other unsaved edits keeps them and reports "conflict". */
  reload(path: string, text: string): "conflict" | undefined {
    const tab = this.find(path);
    if (!tab) return;
    tab.stale = false;
    tab.eol = lineEnding(text);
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
    this.update(path, withText(tab.state, text));
  }

  /** Takes `text` from disk as an edit that leaves the tab saved. */
  replace(path: string, text: string) {
    const tab = this.find(path);
    if (!tab || tab.deleted) return;
    tab.state = withText(tab.state, text);
    tab.saved = tab.state.doc;
    tab.stale = false;
  }

  /** Gives the tab the committed text its gutter marks compare against, null for none, or the 1-based `lines` its
   *  gutter marks instead. */
  setBase(path: string, base: string | null, lines: number[] | null = null) {
    const tab = this.find(path);
    if (tab) tab.state = tab.state.update({ effects: [setBase.of(base), setLines.of(lines)] }).state;
  }

  /** Applies a configuration change to every tab. */
  configure(effects: StateEffect<unknown>) {
    for (const tab of this.list) tab.state = tab.state.update({ effects }).state;
  }

  /** Notes that the tab's file is gone from disk, so the tab counts as unsaved. A `stale` one is still there but
   *  couldn't be reread. */
  markGone(path: string, stale = false) {
    const tab = this.find(path);
    if (!tab) return;
    tab.saved = null;
    tab.preview = false;
    tab.stale = stale;
  }

  /** Notes that the tab's file couldn't be reread after a change on disk. */
  markStale(path: string) {
    const tab = this.find(path);
    if (tab) tab.stale = true;
  }

  private find(path: string | null): Tab | undefined {
    return this.list.find((tab) => tab.path === path);
  }
}

/** Which kind of text `path` has a reading view for, if any. */
function readable(path: string): "svg" | "markdown" | undefined {
  if (isSvg(path)) return "svg";
  return languageFor(path)?.name === "Markdown" ? "markdown" : undefined;
}

export function isDirty(tab: Tab): boolean {
  return !tab.deleted && (!tab.saved || !tab.state.doc.eq(tab.saved));
}

/** `state` after one change that turns its text into `text`. */
function withText(state: EditorState, text: string): EditorState {
  const next = state.toText(text).toString(); // line breaks as the editor spells them
  return state.update({ changes: changeTo(state.doc.toString(), next) }).state;
}

/** The single change turning `from` into `to`: only the span between their common start and end. */
function changeTo(from: string, to: string) {
  let start = 0;
  while (start < from.length && start < to.length && from[start] === to[start]) start++;
  let end = 0;
  while (end < from.length - start && end < to.length - start && from.at(-1 - end) === to.at(-1 - end)) end++;
  return { from: start, to: from.length - end, insert: to.slice(start, to.length - end) };
}
