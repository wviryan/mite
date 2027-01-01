import { invoke } from "@tauri-apps/api/core";
import type { BaseCommit, Branch, BranchInfo, Change } from "./git";

/** A worktree of a repository; detached ones have no branch. */
export type Worktree = { path: string; branch: string | null };

/** The worktrees of the repository holding `path`, main one first; empty outside a repository. */
export const listWorktrees = (path: string): Promise<Worktree[]> => invoke<Worktree[]>("list_worktrees", { path });

/** Creates a worktree on a new `branch` from the HEAD of `path`, beside the main checkout; returns its folder. */
export const createWorktree = (path: string, branch: string): Promise<string> =>
  invoke<string>("create_worktree", { path, branch });

/** Null outside a git repository or before its first commit. */
export const branchInfo = (path: string): Promise<BranchInfo | null> =>
  invoke<BranchInfo | null>("branch_info", { path });

export const listBranches = (path: string): Promise<Branch[]> => invoke<Branch[]>("list_branches", { path });

export const fetchBranches = (path: string): Promise<void> => invoke<void>("fetch_branches", { path });

export const switchBranch = (path: string, name: string, remote: string | null): Promise<void> =>
  invoke<void>("switch_branch", { path, name, remote });

/** The commits offered as diff base, HEAD's first. */
export const baseCommits = (path: string): Promise<BaseCommit[]> => invoke<BaseCommit[]>("base_commits", { path });

/** The files changed since the revision `base`; null outside a git repository or before its first commit. */
export const changes = (path: string, base: string): Promise<Record<string, Change> | null> =>
  invoke<Record<string, Change> | null>("changes", { path, base });
