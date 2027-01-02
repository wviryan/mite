import { SvelteMap, SvelteSet } from "svelte/reactivity";
import type { Change } from "../git/git";
import type { Workspace } from "../workspace/workspaces.svelte";
import { createDir, createFile, renamePath, trashPaths } from "./api";
import { baseName, parentOf, relativeTo, renamedPath } from "../workspace/paths";
import type { Entry } from "./entry";

/** One line of the tree: a file or folder, or, in the folder `entry`, the name being typed for a new one or the
 *  error that listing it gave. */
export type Row = { entry: Entry; depth: number; kind?: "new" | "error" };

/** A workspace's file tree: which folders are open and what they list. */
export class Tree {
  readonly root: Entry;
  readonly open: SvelteSet<string>;
  /** The last listing on disk of each folder that has been open. */
  readonly listings = new SvelteMap<string, Entry[]>();
  /** Why each open folder that couldn't be listed failed. */
  readonly errors = new SvelteMap<string, string>();
  readonly selected = new SvelteSet<string>();
  /** The row a Shift-click selects from: the last one clicked without Shift. */
  anchor: string | null = null;
  /** The row the arrow keys move from: the last one clicked or moved to. */
  cursor = $state<string | null>(null);
  /** Whether the tree has keyboard focus, so its shortcuts apply. */
  focused = false;
  /** The row whose name is being edited. */
  renaming = $state<string | null>(null);
  /** The file or folder being named, before it exists. */
  creating = $state<{ dir: string; kind: "file" | "dir" } | null>(null);

  /** The tree's lines, top to bottom. */
  readonly rows: Row[] = $derived.by(() => this.layout());

  constructor(private readonly workspace: Workspace) {
    const path = workspace.root;
    this.root = { name: baseName(path) || path, path, is_dir: true, ignored: false };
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

  /** Closes every folder; the root stays open. */
  collapseAll() {
    for (const open of this.open) if (open !== this.root.path) this.open.delete(open);
  }

  /** Keeps open folders, the selection and the cursor on the file or folder `from`, now renamed to `to`. */
  renamed(from: string, to: string) {
    for (const paths of [this.open, this.selected]) {
      for (const path of [...paths]) {
        const next = renamedPath(path, from, to);
        if (next === path) continue;
        paths.delete(path);
        paths.add(next);
      }
    }
    this.anchor &&= renamedPath(this.anchor, from, to);
    this.cursor &&= renamedPath(this.cursor, from, to);
  }

  /** Starts editing the name of `row`; the root and deleted rows keep theirs. */
  startRename(row: Entry) {
    if (row.path !== this.root.path && !row.deleted) this.renaming = row.path;
  }

  /** Ends the name edit, renaming the file or folder to `name`; null, empty or the old name leaves it. */
  async rename(name: string | null) {
    const from = this.renaming;
    this.renaming = null;
    if (from === null || !name) return;
    const to = childPath(parentOf(from), name);
    if (to === from) return;
    await renamePath(from, to);
    this.workspace.renamed(from, to);
  }

  /** Opens the name row for a new file or folder: inside the selected folder, next to the selected file, else in
   *  the root. A row already being named stays. */
  startCreate(kind: "file" | "dir") {
    if (this.creating) return;
    const picked = this.selectedRows();
    const [row] = picked;
    let dir = this.root.path;
    if (picked.length === 1) dir = dropDir(row);
    this.open.add(dir);
    this.creating = { dir, kind };
  }

  /** Ends the new name's edit, creating and selecting the file or folder `name`; null or empty creates nothing.
   *  Returns the path of a new file, for the editor to open. */
  async create(name: string | null): Promise<string | undefined> {
    const creating = this.creating;
    this.creating = null;
    if (!creating || !name) return;
    const path = childPath(creating.dir, name);
    await (creating.kind === "file" ? createFile : createDir)(path);
    this.select(path);
    if (creating.kind === "file") return path;
  }

  /** Moves the selected files and folders on screen to the Trash and clears the selection; the root stays. */
  async trash() {
    const picked = this.selectedRows()
      .filter((row) => row.path !== this.root.path && !row.deleted)
      .map((row) => row.path);
    const paths = outermost(picked);
    if (!paths.length) return;
    await trashPaths(paths);
    this.selected.clear();
  }

  /** Moves the files and folders `paths` into the folder `dir`, in order, tabs and tree state following. The root,
   *  rows already in `dir` and rows inside another moved folder stay; the first refused move stops the rest. */
  async moveInto(paths: string[], dir: string) {
    const moving = outermost(paths.filter((path) => path !== this.root.path));
    for (const from of moving.filter((path) => parentOf(path) !== dir)) {
      const to = childPath(dir, baseName(from));
      await renamePath(from, to);
      this.workspace.renamed(from, to);
    }
  }

  /** Selects only `path`. */
  select(path: string) {
    this.selected.clear();
    this.selected.add(path);
    this.anchor = this.cursor = path;
  }

  /** Picks the right-clicked row: alone unless it is already selected; either way the cursor moves there. */
  contextSelect(path: string) {
    if (!this.selected.has(path)) return this.select(path);
    this.cursor = path;
  }

  /** The selected rows on screen, in display order. */
  selectedRows(): Entry[] {
    return this.visible().filter((row) => this.selected.has(row.path));
  }

  /** The selected rows' paths, one per line; `relative` ones start at the root, which itself is ".". */
  selectedPaths(relative: boolean): string {
    const shown = (path: string) =>
      !relative ? path : path === this.root.path ? "." : relativeTo(path, this.root.path);
    return this.selectedRows()
      .map((row) => shown(row.path))
      .join("\n");
  }

  /** Adds `path` to the selection, or takes it out. */
  toggle(path: string) {
    if (!this.selected.delete(path)) this.selected.add(path);
    this.anchor = this.cursor = path;
  }

  /** Selects the visible rows from the anchor to `path`; only `path` if the anchor isn't visible. */
  extendTo(path: string) {
    const rows = this.visible().map((row) => row.path);
    const from = rows.indexOf(this.anchor ?? "");
    if (from < 0) return this.select(path);
    const to = rows.indexOf(path);
    this.selected.clear();
    for (const row of rows.slice(Math.min(from, to), Math.max(from, to) + 1)) this.selected.add(row);
    this.cursor = path;
  }

  /** The row under the cursor, unless it is no longer visible. */
  cursorRow(): Entry | undefined {
    return this.visible().find((row) => row.path === this.cursor);
  }

  /** Moves the cursor `step` rows down (up if negative), selecting that row or, with `extend`, up to it. */
  move(step: number, extend = false) {
    const rows = this.visible();
    const from = rows.findIndex((row) => row.path === this.cursor);
    const to = rows[from < 0 ? 0 : Math.max(0, Math.min(from + step, rows.length - 1))].path;
    if (extend) this.extendTo(to);
    else this.select(to);
  }

  /** Closes the folder under the cursor; on a file or a closed folder, selects the folder holding it. */
  collapse() {
    const row = this.cursorRow();
    if (!row) return;
    if (row.is_dir && this.open.has(row.path)) this.toggleOpen(row.path);
    else if (row.path !== this.root.path) this.select(parentOf(row.path));
  }

  /** Opens the folder under the cursor. */
  expand() {
    const row = this.cursorRow();
    if (row?.is_dir && !this.open.has(row.path)) this.toggleOpen(row.path);
  }

  /** The change the row for `entry` shows: its own, else deleted for a deleted row, else modified for a folder
   *  holding changes. */
  changeOf(entry: Entry): Change | undefined {
    const { git } = this.workspace;
    if (git.changeOf(entry.path)) return git.changeOf(entry.path);
    if (entry.deleted) return "deleted";
    return entry.is_dir && git.changedUnder(entry.path) ? "modified" : undefined;
  }

  /** The rows shown directly under the folder `dir`, in display order. */
  children(dir: Entry): Entry[] {
    // A deleted folder isn't on disk, so it holds only what git still knows about.
    const onDisk = dir.deleted ? [] : this.listings.get(dir.path);
    // Until the listing arrives, a changed file on disk would pass for a deleted one.
    if (!onDisk) return [];
    // Folders first, then by name, like `list_dir`.
    const key = (child: Entry) => `${child.is_dir ? 0 : 1}${child.name.toLowerCase()}`;
    return [...onDisk, ...this.workspace.deletedIn(dir.path, onDisk)]
      .filter((child) => this.workspace.showIgnored || !child.ignored)
      .sort((a, b) => (key(a) < key(b) ? -1 : 1));
  }

  /** Every file and folder the tree shows, top to bottom. */
  visible(): Entry[] {
    return this.rows.filter((row) => !row.kind).map((row) => row.entry);
  }

  private layout(): Row[] {
    const rows: Row[] = [];
    const add = (entry: Entry, depth: number) => {
      rows.push({ entry, depth });
      if (!entry.is_dir || !this.open.has(entry.path)) return;
      if (this.creating?.dir === entry.path) rows.push({ entry, depth: depth + 1, kind: "new" });
      if (this.errors.has(entry.path) && !entry.deleted) rows.push({ entry, depth: depth + 1, kind: "error" });
      else for (const child of this.children(entry)) add(child, depth + 1);
    };
    add(this.root, 0);
    return rows;
  }
}

/** The folder a drop on `row` moves into: a folder row itself, else the folder holding the file. */
export const dropDir = (row: Entry) => (row.is_dir ? row.path : parentOf(row.path));

/** `paths` without those inside another of them: a folder takes its contents along, so acting on those again fails. */
const outermost = (paths: string[]) => paths.filter((path) => !paths.some((dir) => path.startsWith(`${dir}/`)));

/** The path of `name` directly in `dir`; a name holding a "/" is refused. */
function childPath(dir: string, name: string): string {
  if (name.includes("/")) throw new Error(`A name can't contain "/": ${name}`);
  return `${dir}/${name}`;
}
