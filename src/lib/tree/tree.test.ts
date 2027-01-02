import { invoke } from "@tauri-apps/api/core";
import { expect, test, vi } from "vitest";
import { Workspace } from "../workspace/workspaces.svelte";
import type { Entry } from "./entry";
import { dropDir } from "./tree.svelte";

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

const selected = (workspace: Workspace) => [...workspace.tree.selected].sort();

test("select replaces the selection, toggle adds and removes", () => {
  const w = workspace();

  w.tree.select("/a/src");
  w.tree.toggle("/a/b.ts");
  expect(selected(w)).toEqual(["/a/b.ts", "/a/src"]);

  w.tree.toggle("/a/src");
  expect(selected(w)).toEqual(["/a/b.ts"]);

  w.tree.select("/a/out");
  expect(selected(w)).toEqual(["/a/out"]);
});

test("extendTo selects the visible rows from the anchor, downwards and upwards", () => {
  const w = workspace();
  w.tree.toggleOpen("/a/src");
  w.tree.select("/a/src");

  w.tree.extendTo("/a/b.ts");
  expect(selected(w)).toEqual(["/a/b.ts", "/a/src", "/a/src/lib", "/a/src/main.ts"]);

  w.tree.extendTo("/a/out");
  expect(selected(w)).toEqual(["/a/out", "/a/src"]);
});

test("extendTo selects only the target when the anchor row is hidden", () => {
  const w = workspace();
  w.tree.toggleOpen("/a/src");
  w.tree.select("/a/src/main.ts");
  w.tree.toggleOpen("/a/src");

  w.tree.extendTo("/a/b.ts");

  expect(selected(w)).toEqual(["/a/b.ts"]);
});

test("move steps the selection through the visible rows and stops at the ends", () => {
  const w = workspace();

  w.tree.move(1);
  expect(selected(w)).toEqual(["/a"]);

  w.tree.move(1);
  expect(selected(w)).toEqual(["/a/out"]);

  w.tree.move(-1);
  w.tree.move(-1);
  expect(selected(w)).toEqual(["/a"]);
});

test("extending moves grows and shrinks the selection around the anchor", () => {
  const w = workspace();
  w.tree.select("/a/out");

  w.tree.move(1, true);
  w.tree.move(1, true);
  expect(selected(w)).toEqual(["/a/b.ts", "/a/out", "/a/src"]);

  w.tree.move(-1, true);
  expect(selected(w)).toEqual(["/a/out", "/a/src"]);
});

test("moving after a Shift-click starts from the clicked row", () => {
  const w = workspace();
  w.tree.select("/a/out");
  w.tree.extendTo("/a/src");

  w.tree.move(1);

  expect(selected(w)).toEqual(["/a/b.ts"]);
});

test("expand opens a closed folder; collapse closes it, then goes to the parent", () => {
  const w = workspace();
  w.tree.select("/a/src");

  w.tree.expand();
  expect(paths(w)).toContain("/a/src/main.ts");

  w.tree.move(1);
  w.tree.collapse();
  expect(selected(w)).toEqual(["/a/src"]);

  w.tree.collapse();
  expect(paths(w)).not.toContain("/a/src/main.ts");
  expect(selected(w)).toEqual(["/a/src"]);

  w.tree.collapse();
  expect(selected(w)).toEqual(["/a"]);
});

test("collapseAll closes every folder but the root", () => {
  const w = workspace();
  w.tree.toggleOpen("/a/src");
  w.tree.toggleOpen("/a/src/lib");

  w.tree.collapseAll();
  expect(paths(w)).toEqual(["/a", "/a/out", "/a/src", "/a/b.ts"]);

  w.tree.toggleOpen("/a/src");
  expect(paths(w)).not.toContain("/a/src/lib/x.ts");
});

test("a renamed folder stays open and selected, and a namesake prefix is left alone", () => {
  const w = workspace();
  w.tree.toggleOpen("/a/src");
  w.tree.toggleOpen("/a/src/lib");
  w.tree.select("/a/src/lib");
  w.tree.toggle("/a/src-old");
  w.tree.toggle("/a/src");

  w.tree.renamed("/a/src", "/a/code");

  expect([...w.tree.open].sort()).toEqual(["/a", "/a/code", "/a/code/lib"]);
  expect(selected(w)).toEqual(["/a/code", "/a/code/lib", "/a/src-old"]);
  expect([w.tree.anchor, w.tree.cursor]).toEqual(["/a/code", "/a/code"]);
});

test("renaming moves the file on disk and keeps it selected", async () => {
  const w = workspace();
  w.tree.select("/a/b.ts");
  w.tree.startRename(w.tree.cursorRow()!);

  await w.tree.rename("c.ts");

  expect(invoke).toHaveBeenLastCalledWith("rename_path", { from: "/a/b.ts", to: "/a/c.ts" });
  expect(selected(w)).toEqual(["/a/c.ts"]);
  expect(w.tree.renaming).toBeNull();
});

test("a cancelled, empty, unchanged or slashed name renames nothing", async () => {
  const w = workspace();
  vi.mocked(invoke).mockClear();

  for (const name of [null, "", "b.ts"]) {
    w.tree.startRename(entry("/a/b.ts"));
    await w.tree.rename(name);
  }
  w.tree.startRename(entry("/a/b.ts"));
  await expect(w.tree.rename("x/y")).rejects.toThrow("/");

  expect(invoke).not.toHaveBeenCalled();
  expect(w.tree.renaming).toBeNull();
});

test("the root and deleted rows can't be renamed", () => {
  const w = workspace();

  w.tree.startRename(w.tree.root);
  w.tree.startRename({ ...entry("/a/gone.ts"), deleted: true });

  expect(w.tree.renaming).toBeNull();
});

test("trash sends the selected rows that are on screen, without the root or rows inside a selected folder", async () => {
  const w = workspace();
  w.tree.toggleOpen("/a/src");
  w.tree.toggleOpen("/a/src/lib");
  for (const path of ["/a", "/a/src/lib/x.ts", "/a/b.ts"]) w.tree.toggle(path);
  w.tree.toggleOpen("/a/src/lib"); // hides x.ts, which stays selected
  w.tree.toggle("/a/src");
  w.tree.toggle("/a/src/main.ts");
  vi.mocked(invoke).mockClear();

  await w.tree.trash();

  expect(invoke).toHaveBeenCalledExactlyOnceWith("trash_paths", { paths: ["/a/src", "/a/b.ts"] });
  expect(selected(w)).toEqual([]);
});

test("trash does nothing when only the root is selected", async () => {
  const w = workspace();
  w.tree.select("/a");
  vi.mocked(invoke).mockClear();

  await w.tree.trash();

  expect(invoke).not.toHaveBeenCalled();
});

test("a new entry goes into the selected folder, the selected file's folder, else the root", () => {
  const w = workspace();
  const dirFor = (...selection: string[]) => {
    w.tree.creating = null;
    w.tree.selected.clear();
    for (const path of selection) w.tree.toggle(path);
    w.tree.startCreate("file");
    return w.tree.creating!.dir;
  };

  expect(dirFor("/a/src")).toBe("/a/src");
  expect(w.tree.open.has("/a/src")).toBe(true);
  expect(dirFor("/a/src/main.ts")).toBe("/a/src");
  expect(dirFor("/a/src", "/a/b.ts")).toBe("/a");
  expect(dirFor()).toBe("/a");
});

test("creating makes the file or folder, selects it and returns only a new file to open", async () => {
  const w = workspace();
  vi.mocked(invoke).mockClear();

  w.tree.startCreate("file");
  expect(await w.tree.create("new.ts")).toBe("/a/new.ts");
  expect(invoke).toHaveBeenLastCalledWith("create_file", { path: "/a/new.ts" });
  expect(selected(w)).toEqual(["/a/new.ts"]);
  expect(w.tree.creating).toBeNull();

  w.tree.selected.clear();
  w.tree.startCreate("dir");
  expect(await w.tree.create("docs")).toBeUndefined();
  expect(invoke).toHaveBeenLastCalledWith("create_dir", { path: "/a/docs" });
  expect(selected(w)).toEqual(["/a/docs"]);
});

test("a cancelled, empty or slashed new name creates nothing", async () => {
  const w = workspace();
  vi.mocked(invoke).mockClear();

  for (const name of [null, ""]) {
    w.tree.startCreate("file");
    await w.tree.create(name);
  }
  w.tree.startCreate("file");
  await expect(w.tree.create("x/y")).rejects.toThrow("/");

  expect(invoke).not.toHaveBeenCalled();
  expect(w.tree.creating).toBeNull();
});

test("right-click outside the selection selects only that row, inside keeps the selection", () => {
  const w = workspace();
  w.tree.select("/a/src");
  w.tree.toggle("/a/b.ts");

  w.tree.contextSelect("/a/src");
  expect(selected(w)).toEqual(["/a/b.ts", "/a/src"]);

  w.tree.contextSelect("/a/out");
  expect(selected(w)).toEqual(["/a/out"]);
});

test("selected paths are joined in display order, relative ones from the root", () => {
  const w = workspace();
  w.tree.select("/a/b.ts");
  w.tree.toggle("/a");
  w.tree.toggle("/a/src");

  expect(w.tree.selectedPaths(false)).toBe("/a\n/a/src\n/a/b.ts");
  expect(w.tree.selectedPaths(true)).toBe(".\nsrc\nb.ts");
});

test("moving into a folder moves each file on disk, in order, and the selection follows", async () => {
  const w = workspace();
  w.tree.toggleOpen("/a/src");
  w.tree.select("/a/src/main.ts");
  w.tree.toggle("/a/b.ts");
  vi.mocked(invoke).mockClear();

  await w.tree.moveInto(["/a/src/main.ts", "/a/b.ts"], "/a/out");

  expect(vi.mocked(invoke).mock.calls).toEqual([
    ["rename_path", { from: "/a/src/main.ts", to: "/a/out/main.ts" }],
    ["rename_path", { from: "/a/b.ts", to: "/a/out/b.ts" }],
  ]);
  expect(selected(w)).toEqual(["/a/out/b.ts", "/a/out/main.ts"]);
});

test("moving skips the root, rows inside a moved folder and rows already in the folder", async () => {
  const w = workspace();
  vi.mocked(invoke).mockClear();

  await w.tree.moveInto(["/a", "/a/src", "/a/src/lib/x.ts", "/a/out/y.ts"], "/a/out");

  expect(invoke).toHaveBeenCalledExactlyOnceWith("rename_path", { from: "/a/src", to: "/a/out/src" });
});

test("moving stops at the first refused move, keeping the earlier ones", async () => {
  const w = workspace();
  w.tree.select("/a/b.ts");
  vi.mocked(invoke).mockClear();
  vi.mocked(invoke).mockResolvedValueOnce(undefined).mockRejectedValueOnce("exists");

  await expect(w.tree.moveInto(["/a/b.ts", "/a/src/main.ts", "/a/src/lib"], "/a/out")).rejects.toBe("exists");

  expect(invoke).toHaveBeenCalledTimes(2);
  expect(selected(w)).toEqual(["/a/out/b.ts"]);
});

test("a drop lands in a folder row itself, or in the folder holding a file row", () => {
  expect(dropDir(entry("/a/src", true))).toBe("/a/src");
  expect(dropDir(entry("/a/src/main.ts"))).toBe("/a/src");
});

test("the rows place a new name first in its folder and a listing error in place of the children", () => {
  const w = workspace();
  w.tree.toggleOpen("/a/src");
  w.tree.toggleOpen("/a/src/lib");
  w.tree.creating = { dir: "/a/src", kind: "file" };
  w.tree.errors.set("/a/src/lib", "denied");

  const rows = w.tree.rows.map((row) => `${row.depth} ${row.kind ?? ""} ${row.entry.name}`);

  expect(rows.slice(2, 7)).toEqual(["1  src", "2 new src", "2  lib", "3 error lib", "2  main.ts"]);
});

test("a folder not listed yet shows no deleted rows, as its files may all be on disk", () => {
  const w = workspace();
  w.git.changes = new Map([["/a/new/x", "added"]]);
  w.tree.listings.set("/a", [entry("/a/new", true)]);

  w.tree.toggleOpen("/a/new");

  expect(paths(w)).toEqual(["/a", "/a/new"]);
});

test("a row shows its own change, a deleted row without one deleted, a folder with changes under it modified", () => {
  const w = workspace();
  w.git.changes = new Map([
    ["/a/added", "added"],
    ["/a/src/main.ts", "modified"],
  ]);

  expect(w.tree.changeOf({ ...entry("/a/added"), deleted: true })).toBe("added");
  expect(w.tree.changeOf({ ...entry("/a/gone", true), deleted: true })).toBe("deleted");
  expect(w.tree.changeOf(entry("/a/src", true))).toBe("modified");
  expect(w.tree.changeOf(entry("/a/b.ts"))).toBeUndefined();
});
