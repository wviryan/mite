import { invoke } from "@tauri-apps/api/core";
import type { BaseChoice, BaseCommit, Branch, BranchInfo, Change } from "./git";

/** `read` run one at a time: calls made during a run share one rerun after it. */
export function sharedRuns(read: () => Promise<void>): () => Promise<void> {
  let run: Promise<void> | null = null;
  let again = false;
  const drain = async () => {
    try {
      while (again) {
        again = false;
        try {
          await read();
        } catch (error) {
          // A queued rerun supersedes the failed read; only the last one's failure is reported.
          if (!again) throw error;
        }
      }
    } finally {
      run = null;
    }
  };
  return () => {
    again = true;
    run ??= drain();
    return run;
  };
}

/** The git state of one open folder: branch, diff base and the files changed since it. */
export class GitState {
  /** Null outside a git repository or before its first commit. */
  branch = $state<BranchInfo | null>(null);
  branches = $state<Branch[]>([]);
  private branchesCalls = 0;
  fetching = $state(false);
  base = $state<BaseChoice>({ kind: "head" });
  commits = $state<BaseCommit[]>([]);
  private commitsCalls = 0;
  /** Committed-text reads per file: a reply overtaken by a later one is dropped. */
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- bookkeeping, nothing renders it
  readonly baseCalls = new Map<string, number>();
  /** The files under the root changed since the diff base; empty outside a git repository or before its first commit. */
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- replaced whole, never mutated
  changes = $state<Map<string, Change>>(new Map());
  /** Set when `changes` may be outdated; the folder's tree rereads them once the folder is focused. */
  changesStale = $state(true);

  constructor(readonly root: string) {}

  /** Rereads the branch label from git, one run at a time. */
  readonly refreshBranch = sharedRuns(async () => {
    this.branch = await invoke<BranchInfo | null>("branch_info", { path: this.root });
  });

  /** Rereads the branches git knows of; a reply overtaken by a later call is dropped. */
  async refreshBranches() {
    const call = ++this.branchesCalls;
    const branches = await invoke<Branch[]>("list_branches", { path: this.root });
    if (call === this.branchesCalls) this.branches = branches;
  }

  /** Fetches every remote, then rereads the branches. */
  async fetchBranches() {
    this.fetching = true;
    try {
      await invoke("fetch_branches", { path: this.root });
      await this.refreshBranches();
    } finally {
      this.fetching = false;
    }
  }

  /** Checks out `branch`, a remote one as a new local branch tracking it; git's refusal is thrown. */
  async switchBranch({ name, remote }: Branch) {
    await invoke("switch_branch", { path: this.root, name, remote });
    // A linked worktree's git dir is outside the watcher, so nothing else reports the switch.
    this.changesStale = true;
    await Promise.all([this.refreshBranch(), this.refreshBranches()]);
  }

  /** The revision the tree colors and gutter marks compare against. */
  get baseRev(): string {
    return this.base.kind === "commit" ? this.base.hash : "HEAD";
  }

  /** The listed commit the base stands for: HEAD's leads the list, none for a pick no longer listed. */
  get selectedBase(): BaseCommit | undefined {
    const base = this.base;
    if (base.kind === "commit") return this.commits.find((commit) => commit.hash === base.hash);
    return this.commits[0];
  }

  chooseBase({ kind, hash }: BaseCommit) {
    this.base = kind === "commit" ? { kind, hash } : { kind };
  }

  /** Rereads the commits offered as diff base; a reply overtaken by a later call is dropped. */
  async refreshCommits() {
    const call = ++this.commitsCalls;
    const commits = await invoke<BaseCommit[]>("base_commits", { path: this.root });
    if (call === this.commitsCalls) this.commits = commits;
  }

  /** Rereads the changed files from git, one run at a time. */
  readonly refreshChanges = sharedRuns(async () => {
    const changes = await invoke<Record<string, Change> | null>("changes", { path: this.root, base: this.baseRev });
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- replaced whole, never mutated
    this.changes = new Map(Object.entries(changes ?? {}));
  });

  /** Whether any changed file lies under the folder `dir`. */
  changedUnder(dir: string): boolean {
    return [...this.changes.keys()].some((path) => path.startsWith(`${dir}/`));
  }
}
