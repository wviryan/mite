import { Tabs } from "../editor/tabs.svelte";
import { Terminals } from "../terminal/terminals.svelte";

/** One open folder with its own editor tabs, terminals and tree display state. */
export class Workspace {
  readonly root: string;
  readonly tabs = new Tabs();
  readonly terminals = new Terminals();
  showIgnored = $state(true);

  constructor(root: string) {
    this.root = root;
  }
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

  /** Closes the workspace for `root`; closing the active one focuses its right neighbour, else its left one. */
  close(root: string) {
    const index = this.list.findIndex((workspace) => workspace.root === root);
    if (index < 0) return;
    this.list.splice(index, 1);
    if (this.activeRoot === root) this.activeRoot = (this.list[index] ?? this.list[index - 1])?.root ?? null;
  }
}

export const workspaces = new Workspaces();
