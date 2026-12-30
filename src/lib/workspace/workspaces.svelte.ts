import { SvelteMap } from "svelte/reactivity";
import { dirtyTabs, type Tab, Tabs } from "../editor/tabs.svelte";
import { Terminals } from "../terminal/terminals.svelte";

/** One open folder with its own editor tabs, terminals and tree display state. */
export class Workspace {
  readonly root: string;
  readonly tabs = new Tabs();
  readonly terminals = new Terminals();
  showIgnored = $state(true);
  private dirVersions = new SvelteMap<string, number>();
  private rescans = $state(0);

  constructor(root: string) {
    this.root = root;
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
