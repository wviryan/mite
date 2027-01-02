import { EditorState } from "@codemirror/state";
import { beforeEach, expect, test, vi } from "vitest";
import { Tabs } from "../editor/tabs.svelte";
import { type FileMatches, Search, segments } from "./search.svelte";

type Args = { id: number; onMatch: { onmessage: (matches: FileMatches[]) => void } };
type Call = { command: string; args: Args; resolve: (value: unknown) => void; reject: (error: unknown) => void };
const calls: Call[] = [];

vi.mock("@tauri-apps/api/core", () => ({
  Channel: class {
    onmessage = (_: unknown) => {};
  },
  invoke: (command: string, args: unknown) =>
    new Promise((resolve, reject) => calls.push({ command, args: args as Args, resolve, reject })),
}));

beforeEach(() => void (calls.length = 0));

const file = (path: string): FileMatches => ({ path, lines: [{ line: 1, text: "x", ranges: [[0, 1]] }] });

test("a newer search cancels the older one and drops its late results", async () => {
  const search = new Search("/a");
  search.query = "one";
  const older = search.run();
  search.query = "two";
  const newer = search.run();

  const [first, cancel, second] = calls;
  expect(cancel).toMatchObject({ command: "cancel_search", args: { id: first.args.id } });
  second.args.onMatch.onmessage([file("/a/new")]);
  first.args.onMatch.onmessage([file("/a/old")]);
  second.resolve({ matches: 1, truncated: false });
  first.resolve({ matches: 9, truncated: true });
  await Promise.all([older, newer]);

  expect(search.results.map((found) => found.path)).toEqual(["/a/new"]);
  expect(search.summary).toEqual({ matches: 1, truncated: false });
});

/** Waits for the next call of `command` and answers it with `value`. */
async function answer(command: string, value: unknown) {
  await vi.waitFor(() => expect(calls.at(-1)?.command).toBe(command));
  calls.at(-1)!.resolve(value);
}

/** A finished search for "old" that matched once in each of /a/open and /a/closed. */
async function searched() {
  const search = new Search("/a");
  search.query = "old";
  search.replacement = "new";
  const run = search.run();
  calls[0].args.onMatch.onmessage([file("/a/open"), file("/a/closed")]);
  calls[0].resolve({ matches: 2, truncated: false });
  await run;
  return search;
}

test("replace all edits open tabs, rewrites the other files, deleted-file tabs' too, and searches again", async () => {
  const search = await searched();
  const tabs = new Tabs();
  tabs.open("/a/closed", EditorState.create({ doc: "old" }), true);
  tabs.open("/a/open", EditorState.create({ doc: "old" }));
  search.query = "typed since";

  const replaced = search.replaceAll(tabs);
  await answer("ask_replace", true);
  await answer("replace_in_text", { text: "new", count: 1 });
  await answer("replace_in_files", { files: 1, matches: 1 });
  await answer("search_files", { matches: 0, truncated: false });
  await replaced;

  const args = (command: string) => calls.find((call) => call.command === command)!.args;
  expect(args("ask_replace")).toEqual({ matches: 2, files: 2 });
  expect(args("replace_in_text")).toMatchObject({ text: "old", query: "old", replacement: "new" });
  expect(args("replace_in_files")).toMatchObject({ paths: ["/a/closed"], query: "old", replacement: "new" });
  expect(tabs.active!.state.doc.toString()).toBe("new");
});

test("replace all rewrites a file on disk when it is open as a media tab, as when it is closed", async () => {
  const search = await searched();
  const tabs = new Tabs();
  tabs.open("/a/closed", EditorState.create(), false, false, "\n", "pdf");

  const replaced = search.replaceAll(tabs);
  await answer("ask_replace", true);
  await answer("replace_in_files", { files: 2, matches: 2 });
  await answer("search_files", { matches: 0, truncated: false });
  await replaced;

  const call = calls.find((call) => call.command === "replace_in_files")!;
  expect(call.args).toMatchObject({ paths: ["/a/open", "/a/closed"] });
});

test("a cancelled replace all changes nothing", async () => {
  const search = await searched();

  const replaced = search.replaceAll(new Tabs());
  await answer("ask_replace", false);
  await replaced;

  expect(calls.map((call) => call.command)).toEqual(["search_files", "ask_replace"]);
});

test("replace all asks once while its dialog is open", async () => {
  const search = await searched();

  const first = search.replaceAll(new Tabs());
  await search.replaceAll(new Tabs());
  await answer("ask_replace", false);
  await first;

  expect(calls.map((call) => call.command)).toEqual(["search_files", "ask_replace"]);
});

test("replace all is refused when the search stopped at the match limit", async () => {
  const search = await searched();
  search.summary = { matches: 2, truncated: true };

  void search.replaceAll(new Tabs());

  expect(calls.map((call) => call.command)).toEqual(["search_files"]);
});

test("a failed replace stays shown after the search reruns", async () => {
  const search = await searched();

  const replaced = search.replaceAll(new Tabs());
  await answer("ask_replace", true);
  await vi.waitFor(() => expect(calls.at(-1)?.command).toBe("replace_in_files"));
  calls.at(-1)!.reject("/a/closed: denied");
  await answer("search_files", { matches: 2, truncated: false });
  await replaced;

  expect(search.error).toBe("/a/closed: denied");
});

test("a line splits at its matches' byte offsets, clipped to start near the first one", () => {
  expect(
    segments("é a.b a.b", [
      [3, 6],
      [7, 10],
    ]),
  ).toEqual([
    { text: "é ", match: false },
    { text: "a.b", match: true },
    { text: " ", match: false },
    { text: "a.b", match: true },
  ]);
  const long = `${"-".repeat(100)}hit${"-".repeat(1000)}`;
  const [before, hit, after] = segments(long, [[100, 103]]);
  expect(before.text).toBe(`…${"-".repeat(8)}`);
  expect(hit).toEqual({ text: "hit", match: true });
  expect(after.text.length).toBeLessThan(300);
});

test("the text before the first match keeps no wide tab runs and no split characters", () => {
  expect(segments("id\t\t\t\thit", [[6, 9]])[0].text).toBe("id ");
  expect(segments("😀abcdefghit", [[11, 14]])[0].text).toBe("😀abcdefg");
  expect(segments("a😀bcdefghhit", [[12, 15]])[0].text).toBe("…😀bcdefgh");
});

test("a folded file stays folded until the next search", () => {
  const search = new Search("/a");
  search.query = "one";
  void search.run();

  search.fold("/a/x");
  search.fold("/a/y");
  search.fold("/a/y");
  expect([...search.folded]).toEqual(["/a/x"]);

  void search.run();
  expect([...search.folded]).toEqual([]);
});
