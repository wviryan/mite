import { Channel, invoke } from "@tauri-apps/api/core";

/** A file's matching lines; `ranges` are the matches' byte offsets in `text`. */
export type FileMatches = { path: string; lines: { line: number; text: string; ranges: [number, number][] }[] };
export type Summary = { matches: number; truncated: boolean };

/** Rust keys running searches by id, so ids are unique across folders. */
let lastId = 0;

/** The search of one folder: its query, options and the results so far. */
export class Search {
  query = $state("");
  options = $state({ case: false, regex: false, word: false });
  results = $state<FileMatches[]>([]);
  /** Null while no search has finished. */
  summary = $state<Summary | null>(null);
  error = $state("");
  /** The id of the latest run; replies to older ones are dropped. */
  private id = 0;

  constructor(readonly root: string) {}

  /** Cancels the previous search and starts one for the current query, filling `results` as files match. */
  async run() {
    if (this.id) void invoke("cancel_search", { id: this.id });
    const id = (this.id = ++lastId);
    this.results = [];
    this.summary = null;
    this.error = "";
    if (!this.query) return;
    const onMatch = new Channel<FileMatches[]>();
    onMatch.onmessage = (files) => {
      if (this.id === id) this.results.push(...files);
    };
    const { root: path, query, options } = this;
    try {
      const summary = await invoke<Summary>("search", { id, path, query, options: { ...options }, onMatch });
      if (this.id === id) this.summary = summary;
    } catch (error) {
      if (this.id === id) this.error = String(error);
    }
  }
}

// How much of a long line is shown: a little before its first match, then this much in all.
const LEAD = 30;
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

  const lead = parts[0].text.trimStart();
  parts[0].text = lead.length > LEAD ? `…${lead.slice(-LEAD)}` : lead;
  let room = SHOWN;
  return parts.flatMap(({ text, match }) => {
    const shown = text.slice(0, room);
    room -= shown.length;
    return shown ? [{ text: shown, match }] : [];
  });
}
