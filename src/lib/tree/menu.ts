import { invoke } from "@tauri-apps/api/core";
import { workspaceStatus } from "../workspace/workspaces.svelte";
import { Menu, type MenuItemOptions, type PredefinedMenuItemOptions } from "@tauri-apps/api/menu";
import type { Workspace } from "../workspace/workspaces.svelte";
import type { Entry } from "./entry";

type Item = MenuItemOptions | PredefinedMenuItemOptions;

/** Shows the tree's native right-click menu at the mouse: the file actions on `row`, or on the empty area (null)
 *  only New File and New Folder in the root. */
export async function openMenu(workspace: Workspace, row: Entry | null) {
  const { tree } = workspace;
  const run = (action: () => unknown) => () => {
    workspaceStatus.error = "";
    Promise.resolve()
      .then(action)
      .catch((error) => (workspaceStatus.error = String(error)));
  };
  const items: Item[] = [
    { text: "New File", action: run(() => tree.startCreate("file")) },
    { text: "New Folder", action: run(() => tree.startCreate("dir")) },
  ];
  if (row) {
    const picked = tree.selectedRows();
    const root = tree.root.path;
    const dir = row.is_dir ? row.path : row.path.slice(0, row.path.lastIndexOf("/"));
    items.push(
      {
        text: "Rename",
        enabled: picked.length === 1 && row.path !== root,
        action: run(() => tree.startRename(row)),
      },
      { text: "Trash", enabled: picked.some((pick) => pick.path !== root), action: run(() => tree.trash()) },
      { item: "Separator" },
      { text: "Reveal in Finder", action: run(() => invoke("reveal_path", { path: row.path })) },
      { text: "Copy Path", action: run(() => invoke("copy_text", { text: tree.selectedPaths(false) })) },
      { text: "Copy Relative Path", action: run(() => invoke("copy_text", { text: tree.selectedPaths(true) })) },
      { text: "Open in Terminal", action: run(() => workspace.terminals.add(dir)) },
    );
  }
  const menu = await Menu.new({ items });
  await menu.popup();
}
