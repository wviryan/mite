import { SvelteMap, SvelteSet } from "svelte/reactivity";
import type { Workspace } from "../workspace/workspaces.svelte";
import type { Entry } from "./entry";

/** A workspace's file tree: which folders are open and what they list. */
export class TreeState {
  readonly root: Entry;
  readonly open: SvelteSet<string>;
  /** The last listing on disk of each folder that has been open. */
  readonly listings = new SvelteMap<string, Entry[]>();

  constructor(private readonly workspace: Workspace) {
    const path = workspace.root;
    this.root = { name: path.split("/").pop() || path, path, is_dir: true, ignored: false };
    this.open = new SvelteSet([path]);
  }

  /** Opens the folder `path`, or closes it together with the folders inside it. */
  toggleOpen(path: string) {
    if (!this.open.has(path)) {
      this.open.add(path);
      return;
    }
    for (const open of this.open) if (open === path || open.startsWith(`${path}/`)) this.open.delete(open);
  }

  /** The rows shown directly under the folder `dir`, in display order. */
  children(dir: Entry): Entry[] {
    // A deleted folder isn't on disk, so it holds only what git still knows about.
    const onDisk = dir.deleted ? [] : (this.listings.get(dir.path) ?? []);
    // Folders first, then by name, like `list_dir`.
    const key = (child: Entry) => `${child.is_dir ? 0 : 1}${child.name.toLowerCase()}`;
    return [...onDisk, ...this.workspace.deletedIn(dir.path, onDisk)]
      .filter((child) => this.workspace.showIgnored || !child.ignored)
      .sort((a, b) => (key(a) < key(b) ? -1 : 1));
  }

  /** Every row the tree shows, top to bottom. */
  visible(): Entry[] {
    const rows = (entry: Entry): Entry[] =>
      entry.is_dir && this.open.has(entry.path) ? [entry, ...this.children(entry).flatMap(rows)] : [entry];
    return rows(this.root);
  }
}
