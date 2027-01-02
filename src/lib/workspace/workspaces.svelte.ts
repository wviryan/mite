import { SvelteMap } from "svelte/reactivity";
import type { Branch } from "../git/git";
import { composed, GitState } from "../git/git.svelte";
import { isDirty, type Tab, Tabs } from "../editor/tabs.svelte";
import type { Entry } from "../tree/entry";
import { Tree } from "../tree/tree.svelte";
import { Search } from "../search/search.svelte";
import { Terminals } from "../terminal/terminals.svelte";
import { parentOf } from "./paths";

/** One open folder with its own editor tabs, terminals, search and sidebar state. */
export class Workspace {
  readonly root: string;
  readonly tabs = new Tabs();
  readonly terminals = new Terminals();
  readonly search: Search;
  readonly tree: Tree;
  readonly git: GitState;
  sidebar = $state<"tree" | "search">("tree");
  showIgnored = $state(true);
  private dirVersions = new SvelteMap<string, number>();
  private rescans = $state(0);

  constructor(root: string) {
    this.root = root;
    this.search = new Search(root);
    this.git = new GitState(root);
    this.tree = new Tree(this);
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

  /** The deleted files and folders directly in `dir` that `listed`, its listing on disk, doesn't name; with a commit's
   *  changes alone, its changed ones too. Otherwise a file just created would show as deleted until its folder is
   *  listed again. */
  deletedIn(dir: string, listed: Entry[]): Entry[] {
    const onDisk = new Set(listed.map((entry) => composed(entry.name)));
    const prefix = composed(`${dir}/`);
    const depth = dir.split("/").length;
    const deleted = new Map<string, Entry>();
    const anyChange = this.git.commitAlone !== undefined;
    for (const [path, change] of this.git.changes) {
      if (!(anyChange || change === "deleted") || !composed(path).startsWith(prefix)) continue;
      const [name, ...below] = path.split("/").slice(depth);
      if (onDisk.has(composed(name))) continue;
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
        const dir = parentOf(path);
        this.dirVersions.set(dir, (this.dirVersions.get(dir) ?? 0) + 1);
      }
    }
  }
}

/** A tab with unsaved edits and the folder it belongs to. */
export type Unsaved = { workspace: Workspace; tab: Tab };

/** The tabs among `tabs` of `workspace` with unsaved edits. */
export function unsavedIn(workspace: Workspace, tabs: Tab[] = workspace.tabs.list): Unsaved[] {
  return tabs.filter(isDirty).map((tab) => ({ workspace, tab }));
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
    else await workspace.git.switchBranch(branch);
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

/** Rereads the folder's branch label, showing a git failure in the status line. */
export function refreshBranch(workspace: Workspace) {
  workspace.git.refreshBranch().catch((error) => (workspaceStatus.error = `Branch of ${workspace.root}: ${error}`));
}
