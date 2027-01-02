import { Menu, type MenuItemOptions } from "@tauri-apps/api/menu";
import { expect, test, vi } from "vitest";
import { Workspace } from "../workspace/workspaces.svelte";
import { openMenu } from "./menu";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/menu", () => ({ Menu: { new: vi.fn(async () => ({ popup: vi.fn() })) } }));

const file = { name: "b.ts", path: "/a/b.ts", is_dir: false, ignored: false };

/** The menu opened on the row at `path` (null: the empty area) with `selected` rows, as texts to enabled. */
async function menu(path: string | null, ...selected: string[]) {
  const workspace = new Workspace("/a");
  workspace.tree.listings.set("/a", [file]);
  for (const row of selected) workspace.tree.toggle(row);

  await openMenu(workspace, workspace.tree.visible().find((row) => row.path === path) ?? null);

  const items = vi.mocked(Menu.new).mock.lastCall![0]!.items as MenuItemOptions[];
  return Object.fromEntries(items.filter((item) => item.text).map((item) => [item.text, item.enabled ?? true]));
}

test("the empty area only offers new entries", async () => {
  expect(await menu(null)).toEqual({ "New File": true, "New Folder": true });
});

test("Rename needs one row besides the root, Trash any row besides it", async () => {
  expect(await menu("/a/b.ts", "/a/b.ts")).toMatchObject({ Rename: true, Trash: true });
  expect(await menu("/a", "/a")).toMatchObject({ Rename: false, Trash: false });
  expect(await menu("/a/b.ts", "/a", "/a/b.ts")).toMatchObject({ Rename: false, Trash: true });
});
