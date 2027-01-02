import { invoke } from "@tauri-apps/api/core";
import { expect, test, vi } from "vitest";
import { settings } from "../settings/settings.svelte";
import { UNCOMMITTED, baseLabel, filterBases, filterBranches } from "./git";
import { GitState } from "./git.svelte";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

test("names a base commit by its subject, HEAD marked as such", () => {
  const commit = { hash: "a1b2c3d4e5", short: "a1b2c3d", subject: "Fix tabs", parent: "f0" };

  expect(baseLabel({ ...commit, kind: "head" })).toBe("HEAD\u2002·\u2002Fix tabs");
  expect(baseLabel({ ...commit, kind: "commit" })).toBe("Fix tabs");
});

test("names the uncommitted changes entry as such", () => {
  expect(baseLabel(UNCOMMITTED)).toBe("Uncommitted");
});

test("names a base commit without a subject by its short hash", () => {
  const commit = { hash: "a1b2c3d4e5", short: "a1b2c3d", subject: "", parent: "f0" };

  expect(baseLabel({ ...commit, kind: "head" })).toBe("HEAD\u2002·\u2002a1b2c3d");
  expect(baseLabel({ ...commit, kind: "commit" })).toBe("a1b2c3d");
});

test("filters the bases by label word or hash prefix; an empty query keeps all", () => {
  const commit = (hash: string, subject: string) => ({
    hash,
    short: hash.slice(0, 7),
    subject,
    kind: "commit" as const,
    parent: "f0",
  });
  const bases = [UNCOMMITTED, commit("abc1234def", "Add toasts"), commit("9f8e7d6c5b", "Fix the Gear size")];
  const subjects = (query: string) => filterBases(bases, query).map(baseLabel);

  expect(subjects("gear")).toEqual(["Fix the Gear size"]);
  expect(subjects("ABC1234D")).toEqual(["Add toasts"]);
  expect(subjects("1234")).toEqual(["Add toasts"]);
  expect(subjects("7d6c5b")).toEqual([]);
  expect(subjects("UNCOMMITTED")).toEqual(["Uncommitted"]);
  expect(subjects("")).toEqual(["Uncommitted", "Add toasts", "Fix the Gear size"]);
});

const branch = (name: string, remote: string | null = null) => ({ name, remote, current: false, worktree: null });

test("filters branches by a word of their label; an empty query keeps all in order", () => {
  const branches = [branch("main"), branch("fix/Gear"), branch("toasts", "origin")];
  const names = (query: string) => filterBranches(branches, query).map((b) => b.name);

  expect(names("gear")).toEqual(["fix/Gear"]);
  expect(names("ORIGIN/to")).toEqual(["toasts"]);
  expect(names("")).toEqual(["main", "fix/Gear", "toasts"]);
});

test("calls made while git status runs share one rerun", async () => {
  vi.mocked(invoke).mockClear().mockResolvedValue({ "/a/x": "added" });
  const git = new GitState("/a");

  await Promise.all([git.refreshChanges(), git.refreshChanges(), git.refreshChanges()]);

  expect(invoke).toHaveBeenCalledTimes(2);
  expect(git.changes.get("/a/x")).toBe("added");
});

test("calls made while the branch is read share one rerun, whose reply the label ends with", async () => {
  let reply!: (info: unknown) => void;
  vi.mocked(invoke)
    .mockReset()
    .mockImplementationOnce(() => new Promise((resolve) => (reply = resolve)))
    .mockResolvedValue({ branch: "new", head: "bbb2222" });
  const git = new GitState("/a");

  const calls = [git.refreshBranch(), git.refreshBranch(), git.refreshBranch()];
  reply({ branch: "old", head: "aaa1111" });
  await Promise.all(calls);

  expect(invoke).toHaveBeenCalledTimes(2);
  expect(git.branch).toEqual({ branch: "new", head: "bbb2222" });
});

test("a call made during a branch read that fails still rereads the label", async () => {
  vi.mocked(invoke).mockReset().mockRejectedValueOnce("locked").mockResolvedValue({ branch: "new", head: "bbb2222" });
  const git = new GitState("/a");

  await Promise.all([git.refreshBranch(), git.refreshBranch()]);

  expect(git.branch).toEqual({ branch: "new", head: "bbb2222" });
});
test("a folder holds changes when a changed file lies anywhere under it", () => {
  const git = new GitState("/a");

  git.changes = new Map([["/a/sub/deep/f", "modified"]]);

  expect(["/a", "/a/sub", "/a/sub/deep"].map((dir) => git.changedUnder(dir))).toEqual([true, true, true]);
  expect(["/a/su", "/a/sub/deep/f", "/a/other"].map((dir) => git.changedUnder(dir))).toEqual([false, false, false]);
});
test("git's composed names match paths spelled decomposed on disk", async () => {
  const git = new GitState("/a");
  vi.mocked(invoke).mockReset().mockResolvedValue({ "/a/n\u00e9/caf\u00e9": "added" });

  await git.refreshChanges();

  expect(git.changeOf("/a/ne\u0301/cafe\u0301")).toBe("added");
  expect(git.changedUnder("/a/ne\u0301")).toBe(true);
});

test("the diff base is HEAD for the uncommitted changes, else the picked commit's parent, so its own changes show", async () => {
  const git = new GitState("/a");
  expect(git.baseRev).toBe("HEAD");

  git.base = { kind: "commit", hash: "h1", parent: "h0" };
  expect(git.baseRev).toBe("h0");
  git.base = UNCOMMITTED;
  expect(git.baseRev).toBe("HEAD");
});

test("reads the changes against the chosen base", async () => {
  const git = new GitState("/a");
  git.base = { kind: "commit", hash: "h1", parent: "h0" };
  vi.mocked(invoke).mockReset().mockResolvedValue({});

  await git.refreshChanges();

  expect(invoke).toHaveBeenCalledWith("list_changes", { path: "/a", base: "h0" });
});

test("This commit only reads just the picked commit's changes; Uncommitted stays as it is", async () => {
  const git = new GitState("/a");
  settings["git.commitDiff"] = "commit";
  vi.mocked(invoke).mockReset().mockResolvedValue({});

  await git.refreshChanges();
  expect(invoke).toHaveBeenLastCalledWith("list_changes", { path: "/a", base: "HEAD" });
  git.base = { kind: "commit", hash: "h1", parent: "h0" };
  await git.refreshChanges();
  expect(invoke).toHaveBeenLastCalledWith("list_commit_changes", { path: "/a", parent: "h0", commit: "h1" });
  settings["git.commitDiff"] = "since";
});

test("picking a base selects it; HEAD's commit is picked like any other, the uncommitted changes lead", () => {
  const git = new GitState("/a");
  const [head, commit] = (["head", "commit"] as const).map((kind) => ({
    hash: kind,
    short: kind,
    subject: kind,
    kind,
    parent: `${kind}~1`,
  }));
  git.commits = [head, commit];
  expect(git.bases).toEqual([UNCOMMITTED, head, commit]);
  expect(git.selectedBase).toEqual(UNCOMMITTED);

  git.chooseBase(commit);
  expect(git.base).toEqual({ kind: "commit", hash: "commit", parent: "commit~1" });
  expect(git.selectedBase).toEqual(commit);
  git.chooseBase(head);
  expect(git.base).toEqual({ kind: "commit", hash: "head", parent: "head~1" });
  expect(git.selectedBase).toEqual(head);
  git.chooseBase(UNCOMMITTED);
  expect(git.base).toEqual(UNCOMMITTED);

  // A pinned commit no longer listed has no entry.
  git.base = { kind: "commit", hash: "gone", parent: "gone~1" };
  expect(git.selectedBase).toBeUndefined();
});

test("switching to a remote branch names its remote and rereads the branch label", async () => {
  const git = new GitState("/a");
  const info = { branch: "toasts", head: "abc1234" };
  vi.mocked(invoke)
    .mockReset()
    .mockImplementation(async (command) => (command === "read_branch" ? info : []));
  git.changesStale = false;

  await git.switchBranch(branch("toasts", "origin"));

  expect(invoke).toHaveBeenCalledWith("switch_branch", { path: "/a", name: "toasts", remote: "origin" });
  expect(git.branch).toEqual(info);
  expect(git.changesStale).toBe(true);
});
test("a branch list reply overtaken by a later read is dropped", async () => {
  const git = new GitState("/a");
  let replyFirst!: (branches: unknown) => void;
  vi.mocked(invoke)
    .mockReset()
    .mockImplementationOnce(() => new Promise((resolve) => (replyFirst = resolve)))
    .mockResolvedValue([branch("new")]);

  const first = git.refreshBranches();
  await git.refreshBranches();
  replyFirst([branch("old")]);
  await first;

  expect(git.branches).toEqual([branch("new")]);
});
test("only the workspace being fetched counts as fetching, until the fetch ends even in failure", async () => {
  const git = new GitState("/a");
  const other = new GitState("/b");
  let failFetch!: (error: string) => void;
  vi.mocked(invoke).mockImplementationOnce(() => new Promise((_, reject) => (failFetch = reject)));

  const fetch = git.fetchBranches();
  expect([git.fetching, other.fetching]).toEqual([true, false]);

  failFetch("no route");
  await expect(fetch).rejects.toBe("no route");
  expect(git.fetching).toBe(false);
});
