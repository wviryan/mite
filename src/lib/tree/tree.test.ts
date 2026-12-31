import { expect, test, vi } from "vitest";
import { Workspace } from "../workspace/workspaces.svelte";
import type { Entry } from "./entry";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

function entry(path: string, is_dir = false, ignored = false): Entry {
  return { name: path.slice(path.lastIndexOf("/") + 1), path, is_dir, ignored };
}

function workspace() {
  const workspace = new Workspace("/a");
  workspace.tree.listings.set("/a", [entry("/a/b.ts"), entry("/a/out", true, true), entry("/a/src", true)]);
  workspace.tree.listings.set("/a/src", [entry("/a/src/lib", true), entry("/a/src/main.ts")]);
  workspace.tree.listings.set("/a/src/lib", [entry("/a/src/lib/x.ts")]);
  return workspace;
}

const paths = (workspace: Workspace) => workspace.tree.visible().map((row) => row.path);

test("visible rows list open folders' children depth-first, folders first", () => {
  const w = workspace();

  w.tree.toggleOpen("/a/src");

  expect(paths(w)).toEqual(["/a", "/a/out", "/a/src", "/a/src/lib", "/a/src/main.ts", "/a/b.ts"]);
});

test("ignored entries are not visible while hidden", () => {
  const w = workspace();

  w.showIgnored = false;

  expect(paths(w)).toEqual(["/a", "/a/src", "/a/b.ts"]);
});

test("closing a folder also closes the folders inside it", () => {
  const w = workspace();
  w.tree.toggleOpen("/a/src");
  w.tree.toggleOpen("/a/src/lib");

  w.tree.toggleOpen("/a/src");
  w.tree.toggleOpen("/a/src");

  expect(paths(w)).not.toContain("/a/src/lib/x.ts");
});
