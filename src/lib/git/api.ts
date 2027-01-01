import { invoke } from "@tauri-apps/api/core";

/** A worktree of a repository; detached ones have no branch. */
export type Worktree = { path: string; branch: string | null };

/** The worktrees of the repository holding `path`, main one first; empty outside a repository. */
export const listWorktrees = (path: string): Promise<Worktree[]> => invoke<Worktree[]>("list_worktrees", { path });

/** Creates a worktree on a new `branch` from the HEAD of `path`, beside the main checkout; returns its folder. */
export const createWorktree = (path: string, branch: string): Promise<string> =>
  invoke<string>("create_worktree", { path, branch });
