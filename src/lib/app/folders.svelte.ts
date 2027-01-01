import { register } from "../keys/commands";
import { pickFolder } from "./api";
import { createWorktree, listWorktrees, type Worktree } from "../git/api";
import { workspaces, workspaceStatus } from "../workspace/workspaces.svelte";

/**
 * `from` is the folder a new worktree is cut from, null while the picker is closed; `choices` are the worktrees it
 * offers and `naming` is set while it asks for the new branch's name.
 */
export const picker = $state({ from: null as string | null, choices: [] as Worktree[], naming: false });

/**
 * In a repository, offers the active folder's worktrees that aren't open yet, a new worktree and any other folder;
 * outside one it goes straight to the folder dialog.
 */
export async function openFolder() {
  await reportingErrors(async () => {
    const active = workspaces.activeRoot;
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- a local lookup, nothing renders it
    const open = new Set(workspaces.list.map((workspace) => workspace.root));
    const worktrees = active ? await listWorktrees(active) : [];
    if (worktrees.length === 0) return openOther();
    picker.choices = worktrees.filter((worktree) => !open.has(worktree.path));
    picker.naming = false;
    picker.from = active;
  });
}

/** Asks for a folder and opens it as a tab, or focuses its tab when it is already open. */
export async function openOther() {
  close();
  await reportingErrors(async () => {
    const root = await pickFolder();
    if (root) workspaces.open(root);
  });
}

export function openWorktree(path: string) {
  close();
  workspaces.open(path);
}

export async function openNew(branch: string) {
  const from = picker.from;
  if (!from || !branch) return;
  close();
  await reportingErrors(async () => workspaces.open(await createWorktree(from, branch)));
}

export function close() {
  picker.from = null;
}

async function reportingErrors(run: () => Promise<void>) {
  try {
    await run();
    workspaceStatus.error = "";
  } catch (error) {
    workspaceStatus.error = String(error);
  }
}

register("workspace.open", () => void openFolder());
