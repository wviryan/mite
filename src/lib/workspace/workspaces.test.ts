import { EditorState } from "@codemirror/state";
import { invoke } from "@tauri-apps/api/core";
import { expect, test, vi } from "vitest";
import { baseLabel, filterBranches, filterCommits, Workspace, Workspaces } from "./workspaces.svelte";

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

test("calls made while git status runs share one rerun", async () => {
  vi.mocked(invoke).mockClear().mockResolvedValue({ "/a/x": "added" });
  const workspace = new Workspace("/a");

  await Promise.all([workspace.refreshChanges(), workspace.refreshChanges(), workspace.refreshChanges()]);

  expect(invoke).toHaveBeenCalledTimes(2);
  expect(workspace.changes.get("/a/x")).toBe("added");
});

test("calls made while the branch is read share one rerun, whose reply the label ends with", async () => {
  let reply!: (info: unknown) => void;
  vi.mocked(invoke)
    .mockReset()
    .mockImplementationOnce(() => new Promise((resolve) => (reply = resolve)))
    .mockResolvedValue({ branch: "new", head: "bbb2222" });
  const workspace = new Workspace("/a");

  const calls = [workspace.refreshBranch(), workspace.refreshBranch(), workspace.refreshBranch()];
  reply({ branch: "old", head: "aaa1111" });
  await Promise.all(calls);

  expect(invoke).toHaveBeenCalledTimes(2);
  expect(workspace.branch).toEqual({ branch: "new", head: "bbb2222" });
});

test("a call made during a branch read that fails still rereads the label", async () => {
  vi.mocked(invoke).mockReset().mockRejectedValueOnce("locked").mockResolvedValue({ branch: "new", head: "bbb2222" });
  const workspace = new Workspace("/a");

  await Promise.all([workspace.refreshBranch(), workspace.refreshBranch()]);

  expect(workspace.branch).toEqual({ branch: "new", head: "bbb2222" });
});

test("a folder holds changes when a changed file lies anywhere under it", () => {
  const workspace = new Workspace("/a");

  workspace.changes = new Map([["/a/sub/deep/f", "modified"]]);

  expect(["/a", "/a/sub", "/a/sub/deep"].map((dir) => workspace.changedUnder(dir))).toEqual([true, true, true]);
  expect(["/a/su", "/a/sub/deep/f", "/a/other"].map((dir) => workspace.changedUnder(dir))).toEqual([
    false,
    false,
    false,
  ]);
});

test("lists the deleted files and folders of a folder once each, unless the name is on disk", () => {
  const workspace = new Workspace("/a");
  workspace.changes = new Map([
    ["/a/gone.txt", "deleted"],
    ["/a/dir/x", "deleted"],
    ["/a/dir/sub/y", "deleted"],
    ["/a/replaced", "deleted"],
    ["/a/edited", "modified"],
    ["/ab/other", "deleted"],
  ]);
  const listed = [{ name: "replaced", path: "/a/replaced", is_dir: true, ignored: false }];

  expect(workspace.deletedIn("/a", listed)).toEqual([
    { name: "gone.txt", path: "/a/gone.txt", is_dir: false, ignored: false, deleted: true },
    { name: "dir", path: "/a/dir", is_dir: true, ignored: false, deleted: true },
  ]);
});

test("the diff base is HEAD or the picked commit", async () => {
  const workspace = new Workspace("/a");
  expect(workspace.baseRev).toBe("HEAD");

  workspace.base = { kind: "commit", hash: "h1" };
  expect(workspace.baseRev).toBe("h1");
  workspace.base = { kind: "head" };
  expect(workspace.baseRev).toBe("HEAD");
});

test("reads the changes against the chosen base", async () => {
  const workspace = new Workspace("/a");
  workspace.base = { kind: "commit", hash: "h1" };
  vi.mocked(invoke).mockReset().mockResolvedValue({});

  await workspace.refreshChanges();

  expect(invoke).toHaveBeenCalledWith("changes", { path: "/a", base: "h1" });
});

test("picking a listed commit sets the base by its kind and selects it", () => {
  const workspace = new Workspace("/a");
  const [head, commit] = (["head", "commit"] as const).map((kind) => ({
    hash: kind,
    short: kind,
    subject: kind,
    kind,
  }));
  workspace.commits = [head, commit];

  workspace.chooseBase(commit);
  expect(workspace.base).toEqual({ kind: "commit", hash: "commit" });
  expect(workspace.selectedBase).toEqual(commit);
  workspace.chooseBase(head);
  expect(workspace.base).toEqual({ kind: "head" });

  // A pinned commit no longer listed has no entry.
  expect(workspace.selectedBase).toEqual(head);
  workspace.base = { kind: "commit", hash: "gone" };
  expect(workspace.selectedBase).toBeUndefined();
});

test("names a base commit by its subject, HEAD marked as such", () => {
  const commit = { hash: "a1b2c3d4e5", short: "a1b2c3d", subject: "Fix tabs" };

  expect(baseLabel({ ...commit, kind: "head" })).toBe("HEAD\u2002·\u2002Fix tabs");
  expect(baseLabel({ ...commit, kind: "commit" })).toBe("Fix tabs");
});

test("names a base commit without a subject by its short hash", () => {
  const commit = { hash: "a1b2c3d4e5", short: "a1b2c3d", subject: "" };

  expect(baseLabel({ ...commit, kind: "head" })).toBe("HEAD\u2002·\u2002a1b2c3d");
  expect(baseLabel({ ...commit, kind: "commit" })).toBe("a1b2c3d");
});

test("filters the base commits by subject word or hash prefix; an empty query keeps all", () => {
  const commit = (hash: string, subject: string) => ({
    hash,
    short: hash.slice(0, 7),
    subject,
    kind: "commit" as const,
  });
  const commits = [commit("abc1234def", "Add toasts"), commit("9f8e7d6c5b", "Fix the Gear size")];
  const subjects = (query: string) => filterCommits(commits, query).map((c) => c.subject);

  expect(subjects("gear")).toEqual(["Fix the Gear size"]);
  expect(subjects("ABC1234D")).toEqual(["Add toasts"]);
  expect(subjects("1234")).toEqual(["Add toasts"]);
  expect(subjects("7d6c5b")).toEqual([]);
  expect(subjects("")).toEqual(["Add toasts", "Fix the Gear size"]);
});

const branch = (name: string, remote: string | null = null) => ({ name, remote, current: false, worktree: null });

test("filters branches by a word of their label; an empty query keeps all in order", () => {
  const branches = [branch("main"), branch("fix/Gear"), branch("toasts", "origin")];
  const names = (query: string) => filterBranches(branches, query).map((b) => b.name);

  expect(names("gear")).toEqual(["fix/Gear"]);
  expect(names("ORIGIN/to")).toEqual(["toasts"]);
  expect(names("")).toEqual(["main", "fix/Gear", "toasts"]);
});

test("switching to a remote branch names its remote and rereads the branch label", async () => {
  const workspace = new Workspace("/a");
  const info = { branch: "toasts", head: "abc1234" };
  vi.mocked(invoke)
    .mockReset()
    .mockImplementation(async (command) => (command === "branch_info" ? info : []));
  workspace.changesStale = false;

  await workspace.switchBranch(branch("toasts", "origin"));

  expect(invoke).toHaveBeenCalledWith("switch_branch", { path: "/a", name: "toasts", remote: "origin" });
  expect(workspace.branch).toEqual(info);
  expect(workspace.changesStale).toBe(true);
});

test("picking a branch another worktree holds focuses that worktree's folder instead of switching", async () => {
  const workspaces = new Workspaces();
  workspaces.open("/a");
  vi.mocked(invoke).mockReset().mockResolvedValue([]);

  await workspaces.switchBranch(workspaces.active!, { ...branch("main"), worktree: "/b" });

  expect(workspaces.activeRoot).toBe("/b");
  expect(invoke).not.toHaveBeenCalledWith("switch_branch", expect.anything());
});

test("a branch list reply overtaken by a later read is dropped", async () => {
  const workspace = new Workspace("/a");
  let replyFirst!: (branches: unknown) => void;
  vi.mocked(invoke)
    .mockReset()
    .mockImplementationOnce(() => new Promise((resolve) => (replyFirst = resolve)))
    .mockResolvedValue([branch("new")]);

  const first = workspace.refreshBranches();
  await workspace.refreshBranches();
  replyFirst([branch("old")]);
  await first;

  expect(workspace.branches).toEqual([branch("new")]);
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

test("only the workspace being fetched counts as fetching, until the fetch ends even in failure", async () => {
  const workspace = new Workspace("/a");
  const other = new Workspace("/b");
  let failFetch!: (error: string) => void;
  vi.mocked(invoke).mockImplementationOnce(() => new Promise((_, reject) => (failFetch = reject)));

  const fetch = workspace.fetchBranches();
  expect([workspace.fetching, other.fetching]).toEqual([true, false]);

  failFetch("no route");
  await expect(fetch).rejects.toBe("no route");
  expect(workspace.fetching).toBe(false);
});

test("the watched paths are the expanded folders and the open tabs", () => {
  const workspace = new Workspace("/a");
  workspace.tree.toggleOpen("/a/target");

  workspace.tabs.open("/a/node_modules/x.js", EditorState.create({ doc: "" }));

  expect(workspace.shownPaths).toEqual(["/a", "/a/target", "/a/node_modules/x.js"]);
});
