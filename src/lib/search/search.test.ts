import { beforeEach, expect, test, vi } from "vitest";
import { type FileMatches, Search, segments } from "./search.svelte";

type Call = { command: string; args: any; resolve: (value: unknown) => void };
const calls: Call[] = [];

vi.mock("@tauri-apps/api/core", () => ({
  Channel: class {
    onmessage = (_: unknown) => {};
  },
  invoke: (command: string, args: unknown) => new Promise((resolve) => calls.push({ command, args, resolve })),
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

test("a line splits at its matches' byte offsets, clipped to start near the first one", () => {
  expect(segments("é a.b a.b", [[3, 6], [7, 10]])).toEqual([
    { text: "é ", match: false },
    { text: "a.b", match: true },
    { text: " ", match: false },
    { text: "a.b", match: true },
  ]);
  const long = `${"-".repeat(100)}hit${"-".repeat(1000)}`;
  const [before, hit, after] = segments(long, [[100, 103]]);
  expect(before.text).toBe(`…${"-".repeat(30)}`);
  expect(hit).toEqual({ text: "hit", match: true });
  expect(after.text.length).toBeLessThan(300);
});
