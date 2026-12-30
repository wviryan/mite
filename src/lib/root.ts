import { invoke } from "@tauri-apps/api/core";

/** The folder given on the command line, opened at startup; null without one. */
export const initialRoot: Promise<string | null> = invoke<string | null>("initial_root");

/** Asks for a folder in a dialog; null when cancelled. */
export const pickFolder = (): Promise<string | null> => invoke<string | null>("pick_folder");

/** A worktree of a repository; detached ones have no branch. */
export type Worktree = { path: string; branch: string | null };

/** The worktrees of the repository holding `path`, main one first; empty outside a repository. */
export const listWorktrees = (path: string): Promise<Worktree[]> => invoke<Worktree[]>("list_worktrees", { path });
