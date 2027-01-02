import { EditorState } from "@codemirror/state";
import { invoke } from "@tauri-apps/api/core";
import { expect, test, vi } from "vitest";
import { Workspace, Workspaces } from "./workspaces.svelte";
import { settings } from "../settings/settings.svelte";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

test("opening a folder twice keeps one workspace and focuses it", () => {
  const workspaces = new Workspaces();
  workspaces.open("/a");
  workspaces.open("/b");

  workspaces.open("/a");

  expect(workspaces.list.map((w) => w.root)).toEqual(["/a", "/b"]);
  expect(workspaces.active?.root).toBe("/a");
});

test("closing the active workspace focuses its right neighbour, else its left one", () => {
  const workspaces = new Workspaces();
  for (const root of ["/a", "/b", "/c"]) workspaces.open(root);
  workspaces.open("/b");

  workspaces.close("/b");
  expect(workspaces.active?.root).toBe("/c");

  workspaces.close("/c");
  expect(workspaces.active?.root).toBe("/a");
});

test("each workspace keeps its own editor tabs and terminals", () => {
  const workspaces = new Workspaces();
  workspaces.open("/a");
  workspaces.active!.tabs.open("/a/x", EditorState.create({ doc: "" }));
  workspaces.active!.terminals.add();

  workspaces.open("/b");

  expect(workspaces.active?.tabs.list).toHaveLength(0);
  expect(workspaces.active?.terminals.list).toHaveLength(0);
  workspaces.open("/a");
  expect(workspaces.active?.tabs.active?.path).toBe("/a/x");
  expect(workspaces.active?.terminals.list).toHaveLength(1);
});

test("closing the last workspace leaves none active", () => {
  const workspaces = new Workspaces();
  workspaces.open("/a");

  workspaces.close("/a");

  expect(workspaces.list).toHaveLength(0);
  expect(workspaces.active).toBeUndefined();
});

test("unsaved lists the dirty tabs of every workspace", () => {
  const workspaces = new Workspaces();
  for (const root of ["/a", "/b"]) {
    workspaces.open(root);
    workspaces.active!.tabs.open(`${root}/clean`, EditorState.create({ doc: "" }));
    workspaces.active!.tabs.open(`${root}/dirty`, EditorState.create({ doc: "" }));
    const tab = workspaces.active!.tabs.active!;
    tab.state = tab.state.update({ changes: { from: 0, insert: "x" } }).state;
  }

  expect(workspaces.unsaved().map(({ workspace, tab }) => [workspace.root, tab.path])).toEqual([
    ["/a", "/a/dirty"],
    ["/b", "/b/dirty"],
  ]);
});

test("a change batch bumps the folders holding the changed paths only", () => {
  const workspace = new Workspace("/a");
  const before = (dir: string) => workspace.dirVersion(dir);
  const [root, sub, other, file] = ["/a", "/a/sub", "/a/other", "/a/sub/f"].map(before);

  workspace.changed(["/a/sub/f", "/a/g"]);

  expect(workspace.dirVersion("/a")).not.toBe(root);
  expect(workspace.dirVersion("/a/sub")).not.toBe(sub);
  expect(workspace.dirVersion("/a/other")).toBe(other);
  expect(workspace.dirVersion("/a/sub/f")).toBe(file);
});

test("a change of the root itself bumps every folder", () => {
  const workspace = new Workspace("/a");
  const deep = workspace.dirVersion("/a/x/y");

  workspace.changed(["/a"]);

  expect(workspace.dirVersion("/a/x/y")).not.toBe(deep);
});

test("lists the changed files and folders of a folder that are gone from disk, once each", () => {
  const workspace = new Workspace("/a");
  workspace.git.changes = new Map([
    ["/a/gone.txt", "deleted"],
    ["/a/dir/x", "deleted"],
    ["/a/dir/sub/y", "deleted"],
    ["/a/replaced", "deleted"],
    ["/a/added", "added"],
    ["/ab/other", "deleted"],
  ]);
  const listed = [{ name: "replaced", path: "/a/replaced", is_dir: true, ignored: false }];

  expect(workspace.deletedIn("/a", listed)).toEqual([
    { name: "gone.txt", path: "/a/gone.txt", is_dir: false, ignored: false, deleted: true },
    { name: "dir", path: "/a/dir", is_dir: true, ignored: false, deleted: true },
  ]);
});

test("with a commit's changes alone, lists its added and modified files gone from disk too", () => {
  const workspace = new Workspace("/a");
  settings["git.commitDiff"] = "commit";
  workspace.git.base = { kind: "commit", hash: "picked", parent: "before" };
  workspace.git.changes = new Map([["/a/added", "added"]]);

  expect(workspace.deletedIn("/a", []).map((entry) => entry.path)).toEqual(["/a/added"]);
  settings["git.commitDiff"] = "since";
});

test("lists the deleted files of a folder spelled decomposed on disk, whose names git composes", async () => {
  const workspace = new Workspace("/a");
  vi.mocked(invoke).mockReset().mockResolvedValue({ "/a/n\u00e9/gone": "deleted", "/a/n\u00e9/caf\u00e9": "deleted" });
  await workspace.git.refreshChanges();
  const listed = [{ name: "cafe\u0301", path: "/a/ne\u0301/cafe\u0301", is_dir: false, ignored: false }];

  expect(workspace.deletedIn("/a/ne\u0301", listed)).toEqual([
    { name: "gone", path: "/a/ne\u0301/gone", is_dir: false, ignored: false, deleted: true },
  ]);
});

test("names a deleted entry as git spells it, so its committed text is found", async () => {
  const workspace = new Workspace("/a");
  vi.mocked(invoke).mockReset().mockResolvedValue({ "/a/cafe\u0301": "deleted" });
  await workspace.git.refreshChanges();

  expect(workspace.deletedIn("/a", []).map((entry) => entry.path)).toEqual(["/a/cafe\u0301"]);
});

test("picking a branch another worktree holds focuses that worktree's folder instead of switching", async () => {
  const workspaces = new Workspaces();
  workspaces.open("/a");
  vi.mocked(invoke).mockReset().mockResolvedValue([]);

  await workspaces.switchBranch(workspaces.active!, { name: "main", remote: null, current: false, worktree: "/b" });

  expect(workspaces.activeRoot).toBe("/b");
  expect(invoke).not.toHaveBeenCalledWith("switch_branch", expect.anything());
});

test("stepping tabs walks the editor tabs, then the terminals, and wraps at both ends", () => {
  const workspace = new Workspace("/a");
  for (const path of ["/a/x", "/a/y"]) workspace.tabs.open(path, EditorState.create({ doc: "" }));
  workspace.terminals.add();
  workspace.terminals.add();
  workspace.terminals.shown = false;
  workspace.tabs.focus("/a/x");
  const current = () => (workspace.terminals.shown ? workspace.terminals.activeKey : workspace.tabs.activePath);
  const visited = (delta: 1 | -1) =>
    [1, 2, 3, 4].map(() => {
      workspace.stepTab(delta);
      return current();
    });

  expect(visited(1)).toEqual(["/a/y", 1, 2, "/a/x"]);
  expect(visited(-1)).toEqual([2, 1, "/a/y", "/a/x"]);
});

test("the watched paths are the expanded folders and the open tabs", () => {
  const workspace = new Workspace("/a");
  workspace.tree.toggleOpen("/a/target");

  workspace.tabs.open("/a/node_modules/x.js", EditorState.create({ doc: "" }));

  expect(workspace.shownPaths).toEqual(["/a", "/a/target", "/a/node_modules/x.js"]);
});
