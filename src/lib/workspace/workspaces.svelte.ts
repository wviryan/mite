import { invoke } from "@tauri-apps/api/core";
import { SvelteMap } from "svelte/reactivity";
import { dirtyTabs, type Tab, Tabs } from "../editor/tabs.svelte";
import type { Entry } from "../tree/entry";
import { TreeState } from "../tree/tree.svelte";
import { Search } from "../search/search.svelte";
import { Terminals } from "../terminal/terminals.svelte";

/** The folder's checked-out branch (null when detached), short commit hash. */
export type BranchInfo = { branch: string | null; head: string };

/** A commit the folder can compare against, as listed by git. */
export type BaseCommit = { hash: string; short: string; subject: string; kind: "head" | "commit" };

/** The picked diff base; HEAD follows the repository, a commit stays pinned. */
export type BaseChoice = { kind: "head" } | { kind: "commit"; hash: string };

/** A commit as the diff base is named, HEAD's marked as such; en spaces keep the mark apart, as HTML collapses plain ones. */
export function baseLabel({ kind, short, subject }: BaseCommit): string {
  return `${kind === "head" ? "HEAD\u2002·\u2002" : ""}${subject || short}`;
}

/** The commits whose hash or subject matches `query`, ignoring case; an empty query keeps all. */
export function filterCommits(commits: BaseCommit[], query: string): BaseCommit[] {
  const wanted = query.toLowerCase();
  return commits.filter(
    ({ hash, short, subject }) =>
      short.includes(wanted) || hash.startsWith(wanted) || subject.toLowerCase().includes(wanted),
  );
}

/** A local branch, or with `remote` one only on that remote; `worktree` is the folder of another worktree holding it. */
export type Branch = { name: string; remote: string | null; current: boolean; worktree: string | null };

/** A branch as git names it, a remote one prefixed by its remote. */
export function branchLabel({ name, remote }: Branch): string {
  return remote ? `${remote}/${name}` : name;
}

/** The branches whose label contains `query`, ignoring case; an empty query keeps all. */
export function filterBranches(branches: Branch[], query: string): Branch[] {
  const wanted = query.toLowerCase();
  return branches.filter((branch) => branchLabel(branch).toLowerCase().includes(wanted));
}

/** How a file differs from the diff base; untracked files count as added. */
export type Change = "added" | "modified" | "deleted";

/** `read` run one at a time: calls made during a run share one rerun after it. */
function sharedRuns(read: () => Promise<void>): () => Promise<void> {
  let run: Promise<void> | null = null;
  let again = false;
  const drain = async () => {
    try {
      while (again) {
        again = false;
        try {
          await read();
        } catch (error) {
          // A queued rerun supersedes the failed read; only the last one's failure is reported.
          if (!again) throw error;
        }
      }
    } finally {
      run = null;
    }
  };
  return () => {
    again = true;
    run ??= drain();
    return run;
  };
}

/** One open folder with its own editor tabs, terminals, search and sidebar state. */
export class Workspace {
  readonly root: string;
  readonly tabs = new Tabs();
  readonly terminals = new Terminals();
  readonly search: Search;
  readonly tree: TreeState;
  sidebar = $state<"tree" | "search">("tree");
  showIgnored = $state(true);
  /** Null outside a git repository or before its first commit. */
  branch = $state<BranchInfo | null>(null);
  branches = $state<Branch[]>([]);
  private branchesCalls = 0;
  fetching = $state(false);
  base = $state<BaseChoice>({ kind: "head" });
  commits = $state<BaseCommit[]>([]);
  private commitsCalls = 0;
  /** Committed-text reads per file: a reply overtaken by a later one is dropped. */
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- bookkeeping, nothing renders it
  readonly baseCalls = new Map<string, number>();
  /** The files under the root changed since the diff base; empty outside a git repository or before its first commit. */
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- replaced whole, never mutated
  changes = $state<Map<string, Change>>(new Map());
  /** Set when `changes` may be outdated; the folder's tree rereads them once the folder is focused. */
  changesStale = $state(true);
  private dirVersions = new SvelteMap<string, number>();
  private rescans = $state(0);

  constructor(root: string) {
    this.root = root;
    this.search = new Search(root);
    this.tree = new TreeState(this);
  }

  /** The expanded folders and open tabs' files: what on screen follows the disk. */
  get shownPaths(): string[] {
    return [...this.tree.open, ...this.tabs.list.map((tab) => tab.path)];
  }

  /** Keeps tabs and tree state on the file or folder `from`, now renamed or moved to `to`. */
  renamed(from: string, to: string) {
    this.tabs.renamed(from, to);
    this.tree.renamed(from, to);
  }

  /** Focuses the tab `delta` steps away in the row of editor tabs then terminal tabs, wrapping at the ends. */
  stepTab(delta: 1 | -1) {
    const { tabs, terminals } = this;
    const row = [...tabs.list.map((tab) => tab.path), ...terminals.list.map((tab) => tab.key)];
    if (!row.length) return;
    const current = terminals.shown ? terminals.activeKey : tabs.activePath;
    const index = row.findIndex((id) => id === current);
    // With no current tab, stepping back starts at the last one.
    const from = index < 0 && delta < 0 ? 0 : index;
    const next = row[(from + delta + row.length) % row.length];
    terminals.shown = typeof next === "number";
    if (typeof next === "number") terminals.focus(next);
    else tabs.focus(next);
  }

  /** Rereads the branch label from git, one run at a time. */
  readonly refreshBranch = sharedRuns(async () => {
    this.branch = await invoke<BranchInfo | null>("branch_info", { path: this.root });
  });

  /** Rereads the branches git knows of; a reply overtaken by a later call is dropped. */
  async refreshBranches() {
    const call = ++this.branchesCalls;
    const branches = await invoke<Branch[]>("list_branches", { path: this.root });
    if (call === this.branchesCalls) this.branches = branches;
  }

  /** Fetches every remote, then rereads the branches. */
  async fetchBranches() {
    this.fetching = true;
    try {
      await invoke("fetch_branches", { path: this.root });
      await this.refreshBranches();
    } finally {
      this.fetching = false;
    }
  }

  /** Checks out `branch`, a remote one as a new local branch tracking it; git's refusal is thrown. */
  async switchBranch({ name, remote }: Branch) {
    await invoke("switch_branch", { path: this.root, name, remote });
    // A linked worktree's git dir is outside the watcher, so nothing else reports the switch.
    this.changesStale = true;
    await Promise.all([this.refreshBranch(), this.refreshBranches()]);
  }

  /** The revision the tree colors and gutter marks compare against. */
  get baseRev(): string {
    return this.base.kind === "commit" ? this.base.hash : "HEAD";
  }

  /** The listed commit the base stands for: HEAD's leads the list, none for a pick no longer listed. */
  get selectedBase(): BaseCommit | undefined {
    const base = this.base;
    if (base.kind === "commit") return this.commits.find((commit) => commit.hash === base.hash);
    return this.commits[0];
  }

  chooseBase({ kind, hash }: BaseCommit) {
    this.base = kind === "commit" ? { kind, hash } : { kind };
  }

  /** Rereads the commits offered as diff base; a reply overtaken by a later call is dropped. */
  async refreshCommits() {
    const call = ++this.commitsCalls;
    const commits = await invoke<BaseCommit[]>("base_commits", { path: this.root });
    if (call === this.commitsCalls) this.commits = commits;
  }

  /** Rereads the changed files from git, one run at a time. */
  readonly refreshChanges = sharedRuns(async () => {
    const changes = await invoke<Record<string, Change> | null>("changes", { path: this.root, base: this.baseRev });
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- replaced whole, never mutated
    this.changes = new Map(Object.entries(changes ?? {}));
  });

  /** Whether any changed file lies under the folder `dir`. */
  changedUnder(dir: string): boolean {
    return [...this.changes.keys()].some((path) => path.startsWith(`${dir}/`));
  }

  /** The deleted files and folders directly in `dir` that `listed`, its listing on disk, doesn't name. */
  deletedIn(dir: string, listed: Entry[]): Entry[] {
    const onDisk = new Set(listed.map((entry) => entry.name));
    const deleted = new Map<string, Entry>();
    for (const [path, change] of this.changes) {
      if (change !== "deleted" || !path.startsWith(`${dir}/`)) continue;
      const [name, ...below] = path.slice(dir.length + 1).split("/");
      if (onDisk.has(name)) continue;
      deleted.set(name, { name, path: `${dir}/${name}`, is_dir: below.length > 0, ignored: false, deleted: true });
    }
    return [...deleted.values()];
  }

  /** Changes whenever the listing of the folder `dir` may have changed on disk. */
  dirVersion(dir: string): number {
    return this.rescans + (this.dirVersions.get(dir) ?? 0);
  }

  /** Marks the folders holding `paths` as changed; the root itself means every folder. */
  changed(paths: string[]) {
    for (const path of paths) {
      if (path === this.root) this.rescans++;
      else {
        const dir = path.slice(0, path.lastIndexOf("/"));
        this.dirVersions.set(dir, (this.dirVersions.get(dir) ?? 0) + 1);
      }
    }
  }
}

/** A tab with unsaved edits and the folder it belongs to. */
export type Unsaved = { workspace: Workspace; tab: Tab };

/** The tabs among `tabs` of `workspace` with unsaved edits. */
export function unsavedIn(workspace: Workspace, tabs: Tab[] = workspace.tabs.list): Unsaved[] {
  return dirtyTabs(tabs).map((tab) => ({ workspace, tab }));
}

/** Open folders and the focused one; each folder appears once. */
export class Workspaces {
  list = $state<Workspace[]>([]);
  activeRoot = $state<string | null>(null);

  get active(): Workspace | undefined {
    return this.list.find((workspace) => workspace.root === this.activeRoot);
  }

  /** Focuses the workspace for `root`, adding it when it isn't open yet. */
  open(root: string) {
    if (!this.list.some((workspace) => workspace.root === root)) this.list.push(new Workspace(root));
    this.activeRoot = root;
  }

  /** Checks out `branch` in `workspace`; one another worktree holds opens that worktree's folder instead. */
  async switchBranch(workspace: Workspace, branch: Branch) {
    if (branch.worktree) this.open(branch.worktree);
    else await workspace.switchBranch(branch);
  }

  /** Tabs with unsaved edits across every open folder. */
  unsaved(): Unsaved[] {
    return this.list.flatMap((workspace) => unsavedIn(workspace));
  }

  /** Closes the workspace for `root`; closing the active one focuses its right neighbour, else its left one. */
  close(root: string) {
    const index = this.list.findIndex((workspace) => workspace.root === root);
    if (index < 0) return;
    this.list.splice(index, 1);
    if (this.activeRoot === root) this.activeRoot = (this.list[index] ?? this.list[index - 1])?.root ?? null;
  }
}

export const workspaces = new Workspaces();

/** The last failed action on a folder or its tree, such as opening, renaming or switching branch. */
export const workspaceStatus = $state({ error: "" });
