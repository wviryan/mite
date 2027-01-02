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
export const readBranch = (path: string): Promise<BranchInfo | null> =>
  invoke<BranchInfo | null>("read_branch", { path });

export const listBranches = (path: string): Promise<Branch[]> => invoke<Branch[]>("list_branches", { path });

export const fetchBranches = (path: string): Promise<void> => invoke<void>("fetch_branches", { path });

export const switchBranch = (path: string, name: string, remote: string | null): Promise<void> =>
  invoke<void>("switch_branch", { path, name, remote });

/** The commits offered as diff base, HEAD's first. */
export const listBaseCommits = (path: string): Promise<BaseCommit[]> =>
  invoke<BaseCommit[]>("list_base_commits", { path });

/** The files changed since the revision `base`; null outside a git repository or before its first commit. */
export const listChanges = (path: string, base: string): Promise<Record<string, Change> | null> =>
  invoke<Record<string, Change> | null>("list_changes", { path, base });

/** What `commit` changed against `parent`; null outside a git repository or when either is unknown. */
export const listCommitChanges = (
  path: string,
  parent: string,
  commit: string,
): Promise<Record<string, Change> | null> =>
  invoke<Record<string, Change> | null>("list_commit_changes", { path, parent, commit });
