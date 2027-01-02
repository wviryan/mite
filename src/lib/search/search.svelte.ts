import { Channel } from "@tauri-apps/api/core";
import { SvelteSet } from "svelte/reactivity";
import type { Tabs } from "../editor/tabs.svelte";
import { askReplace, cancelSearch, replaceInFiles, replaceInText, searchFiles } from "./api";

/** A file's matching lines; `ranges` are the matches' byte offsets in `text`. */
export type FileMatches = { path: string; lines: { line: number; text: string; ranges: [number, number][] }[] };
export type Summary = { matches: number; truncated: boolean };

/** Rust keys running searches by id, so ids are unique across folders. */
let lastId = 0;

export type Options = { case: boolean; regex: boolean; word: boolean };

/** The search of one folder: its query, options, replacement and the results so far. */
export class Search {
  query = $state("");
  options = $state({ case: false, regex: false, word: false });
  replacement = $state("");
  replaceShown = $state(false);
  results = $state<FileMatches[]>([]);
  /** Paths of the files whose lines are hidden. */
  readonly folded = new SvelteSet<string>();
  /** Null while no search has finished. */
  summary = $state<Summary | null>(null);
  /** From Replace all until the search after it; the dialog doesn't block the window. */
  replacing = $state(false);
  error = $state("");
  /** The id of the latest run; replies to older ones are dropped. */
  private id = 0;
  /** The query and options `results` were found with; the inputs may have changed since. */
  private ran: { query: string; options: Options } = { query: "", options: this.options };

  constructor(readonly root: string) {}

  fold(path: string) {
    if (!this.folded.delete(path)) this.folded.add(path);
  }

  /** Cancels the previous search and starts one for the current query, filling `results` as files match. */
  async run() {
    if (this.id) void cancelSearch(this.id);
    const id = (this.id = ++lastId);
    this.results = [];
    this.folded.clear();
    this.summary = null;
    this.error = "";
    if (!this.query) return;
    const onMatch = new Channel<FileMatches[]>();
    onMatch.onmessage = (files) => {
      if (this.id === id) this.results.push(...files);
    };
    const { root: path, query } = this;
    const options = { ...this.options };
    this.ran = { query, options };
    try {
      const summary = await searchFiles(id, path, query, options, onMatch);
      if (this.id === id) this.summary = summary;
    } catch (error) {
      if (this.id === id) this.error = String(error);
    }
  }

  /** Once confirmed, replaces the found matches: files open in `tabs` change there, unsaved, and the others, those
   *  with only a deleted-file or media tab too, on disk. Then searches again. Does nothing when the search stopped at
   *  its limit, as not all files are listed. */
  async replaceAll(tabs: Tabs) {
    if (this.replacing || !this.summary?.matches || this.summary.truncated) return;
    this.replacing = true;
    try {
      await this.confirmAndReplace(tabs, this.summary.matches);
    } finally {
      this.replacing = false;
    }
  }

  private async confirmAndReplace(tabs: Tabs, matches: number) {
    const { replacement, ran } = this;
    const paths = this.results.map((file) => file.path);
    if (!(await askReplace(matches, paths.length))) return;
    let failure = "";
    try {
      const closed: string[] = [];
      for (const path of paths) {
        // A media tab holds no text, so its file changes on disk.
        const tab = tabs.list.find((open) => open.path === path && !open.deleted && !open.media);
        if (!tab) {
          closed.push(path);
          continue;
        }
        const text = tab.state.doc.toString();
        const replaced = await replaceInText(text, ran.query, ran.options, replacement);
        if (replaced.count) tabs.edit(path, replaced.text);
      }
      if (closed.length) await replaceInFiles(closed, ran.query, ran.options, replacement);
    } catch (error) {
      failure = String(error);
    }
    await this.run();
    if (failure) this.error = failure;
  }
}

// How much of a long line is shown: a few characters before its first match, so the match stays visible at
// sidebar width, then this much in all.
const LEAD = 8;
const SHOWN = 200;

/** `text` cut into plain and matching parts, from shortly before the first match of `ranges` (byte offsets). */
export function segments(text: string, ranges: [number, number][]): { text: string; match: boolean }[] {
  const bytes = new TextEncoder().encode(text);
  const decoder = new TextDecoder();
  const slice = (from: number, to?: number) => decoder.decode(bytes.subarray(from, to));
  const parts: { text: string; match: boolean }[] = [];
  let end = 0;
  for (const [from, to] of ranges) {
    parts.push({ text: slice(end, from), match: false }, { text: slice(from, to), match: true });
    end = to;
  }
  parts.push({ text: slice(end), match: false });

  // Code points, so a cut never splits one; a run of spaces or tabs takes one column, so it can't push the match away.
  const lead = Array.from(parts[0].text.trimStart().replace(/\s+/g, " "));
  parts[0].text = (lead.length > LEAD ? "…" : "") + lead.slice(-LEAD).join("");
  let room = SHOWN;
  return parts.flatMap(({ text, match }) => {
    const shown = text.slice(0, room);
    room -= shown.length;
    return shown ? [{ text: shown, match }] : [];
  });
}
