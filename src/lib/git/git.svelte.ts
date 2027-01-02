import { settings } from "../settings/settings.svelte";
import {
  fetchBranches,
  listBaseCommits,
  listBranches,
  listChanges,
  listCommitChanges,
  readBranch,
  switchBranch,
} from "./api";
import {
  UNCOMMITTED,
  type BaseChoice,
  type BaseCommit,
  type BaseEntry,
  type Branch,
  type BranchInfo,
  type Change,
} from "./git";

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

/** `path` composed (NFC). git lists names so, while a folder listing keeps the disk's spelling, which may be
 *  decomposed: paths from both are matched in this form. */
export const composed = (path: string) => path.normalize("NFC");

/** The git state of one open folder: branch, diff base and the files changed since it. */
export class GitState {
  /** Null outside a git repository or before its first commit. */
  branch = $state<BranchInfo | null>(null);
  branches = $state<Branch[]>([]);
  private branchesCalls = 0;
  fetching = $state(false);
  base = $state<BaseChoice>(UNCOMMITTED);
  commits = $state<BaseCommit[]>([]);
  private commitsCalls = 0;
  /** Committed-text reads per file: a reply overtaken by a later one is dropped. */
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- bookkeeping, nothing renders it
  readonly baseCalls = new Map<string, number>();
  /** The files under the root changed since the diff base, or by the picked commit alone (`git.commitDiff`), spelled as
   *  git lists them; empty outside a git repository or before its first commit. */
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- replaced whole, never mutated
  changes = $state<Map<string, Change>>(new Map());
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- derived whole, never mutated
  private composedChanges = $derived(new Map([...this.changes].map(([path, change]) => [composed(path), change])));
  /** Set when `changes` may be outdated; WorkspaceSync rereads them once the folder is focused. */
  changesStale = $state(true);

  constructor(readonly root: string) {}

  /** Rereads the branch label from git, one run at a time. */
  readonly refreshBranch = sharedRuns(async () => {
    this.branch = await readBranch(this.root);
  });

  /** Rereads the branches git knows of; a reply overtaken by a later call is dropped. */
  async refreshBranches() {
    const call = ++this.branchesCalls;
    const branches = await listBranches(this.root);
    if (call === this.branchesCalls) this.branches = branches;
  }

  /** Fetches every remote, then rereads the branches. */
  async fetchBranches() {
    this.fetching = true;
    try {
      await fetchBranches(this.root);
      await this.refreshBranches();
    } finally {
      this.fetching = false;
    }
  }

  /** Checks out `branch`, a remote one as a new local branch tracking it; git's refusal is thrown. */
  async switchBranch({ name, remote }: Branch) {
    await switchBranch(this.root, name, remote);
    // A linked worktree's git dir is outside the watcher, so nothing else reports the switch.
    this.changesStale = true;
    await Promise.all([this.refreshBranch(), this.refreshBranches()]);
  }

  /** The revision the tree colors and gutter marks compare against: HEAD for the uncommitted changes, else the picked
   *  commit's parent, so the commit's own changes show with those made since. */
  get baseRev(): string {
    return this.base.kind === "commit" ? this.base.parent : "HEAD";
  }

  /** The picked commit when only its own changes show (`git.commitDiff`). */
  private get commitAlone() {
    return this.base.kind === "commit" && settings["git.commitDiff"] === "commit" ? this.base : undefined;
  }

  /** The revision holding the text of `path`, a changed file gone from disk: the base, or with a commit's changes alone
   *  that commit, its parent when the commit deleted the file. */
  goneRev(path: string): string {
    const commit = this.commitAlone;
    if (!commit) return this.baseRev;
    return this.changeOf(path) === "deleted" ? commit.parent : commit.hash;
  }

  /** The diff base picker's entries: the uncommitted changes, then the listed commits, HEAD's first. */
  get bases(): BaseEntry[] {
    return [UNCOMMITTED, ...this.commits];
  }

  /** The entry the base stands for; none for a commit no longer listed. */
  get selectedBase(): BaseEntry | undefined {
    const base = this.base;
    if (base.kind === "uncommitted") return UNCOMMITTED;
    return this.commits.find((commit) => commit.hash === base.hash);
  }

  /** Picks `entry` as the base; HEAD's commit is pinned like any other. */
  chooseBase(entry: BaseEntry) {
    this.base = entry.kind === "uncommitted" ? UNCOMMITTED : { kind: "commit", hash: entry.hash, parent: entry.parent };
  }

  /** Rereads the commits offered as diff base; a reply overtaken by a later call is dropped. */
  async refreshCommits() {
    const call = ++this.commitsCalls;
    const commits = await listBaseCommits(this.root);
    if (call === this.commitsCalls) this.commits = commits;
  }

  /** Rereads the changed files from git, one run at a time. */
  readonly refreshChanges = sharedRuns(async () => {
    const commit = this.commitAlone;
    const changed = commit
      ? await listCommitChanges(this.root, commit.parent, commit.hash)
      : await listChanges(this.root, this.baseRev);
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- replaced whole, never mutated
    this.changes = new Map(Object.entries(changed ?? {}));
  });

  /** How the file or folder at `path` differs from the base, as git lists it. */
  changeOf(path: string): Change | undefined {
    return this.composedChanges.get(composed(path));
  }

  /** Whether any changed file lies under the folder `dir`. */
  changedUnder(dir: string): boolean {
    const prefix = composed(`${dir}/`);
    return [...this.composedChanges.keys()].some((path) => path.startsWith(prefix));
  }
}
