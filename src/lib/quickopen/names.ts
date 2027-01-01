import { nameIn } from "../editor/files.svelte";
import type { Workspace } from "../workspace/workspaces.svelte";

/** What quick open offers: the open tabs first, then the `listed` files; whole paths for those outside the folder. */
export function offered(workspace: Workspace, listed: string[]): string[] {
  const tabs = workspace.tabs.list.map((tab) => tab.path);
  return [...new Set([...tabs, ...listed].map((path) => nameIn(workspace, path)))];
}

/** The path behind an offered `name`. */
export const pathOf = (workspace: Workspace, name: string) =>
  name.startsWith("/") ? name : `${workspace.root}/${name}`;
