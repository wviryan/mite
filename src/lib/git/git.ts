/** The folder's checked-out branch and short commit hash; the branch is null when detached, which shows the commit. */
export type BranchInfo = { branch: string | null; head: string };

/** A commit the folder can compare against, as listed by git; `parent` is what picking it compares against, so its own
 *  changes show (the empty tree for a root commit, itself for a shallow clone's oldest). */
export type BaseCommit = { hash: string; short: string; subject: string; kind: "head" | "commit"; parent: string };

/** The default diff base: the files as they differ from HEAD. */
export const UNCOMMITTED = { kind: "uncommitted" } as const;

/** An entry of the diff base picker: the uncommitted changes, then the listed commits. */
export type BaseEntry = typeof UNCOMMITTED | BaseCommit;

/** The picked diff base; the uncommitted changes follow the repository, a commit stays pinned and compares against its
 *  `parent`. */
export type BaseChoice = typeof UNCOMMITTED | { kind: "commit"; hash: string; parent: string };

/** A picker entry's identity: a commit's hash, none for the uncommitted changes. */
export const baseKey = (entry: BaseEntry) => (entry.kind === "uncommitted" ? "" : entry.hash);

/** A picker entry as named, HEAD's commit marked as such; en spaces keep the mark apart, as HTML collapses plain ones. */
export function baseLabel(entry: BaseEntry): string {
  if (entry.kind === "uncommitted") return "Uncommitted";
  return `${entry.kind === "head" ? "HEAD\u2002·\u2002" : ""}${entry.subject || entry.short}`;
}

/** The entries whose label or, for a commit, hash matches `query`, ignoring case; an empty query keeps all. */
export function filterBases(entries: BaseEntry[], query: string): BaseEntry[] {
  const wanted = query.toLowerCase();
  return entries.filter(
    (entry) =>
      baseLabel(entry).toLowerCase().includes(wanted) ||
      (entry.kind !== "uncommitted" && (entry.short.includes(wanted) || entry.hash.startsWith(wanted))),
  );
}

/** A local branch, or with `remote` one only on that remote; `worktree` is the folder of another worktree holding it. */
export type Branch = { name: string; remote: string | null; current: boolean; worktree: string | null };

/** A branch as git names it, a remote one prefixed by its remote. */
export function branchLabel({ name, remote }: Branch): string {
  return remote ? `${remote}/${name}` : name;
}

/** The branches whose label contains `query`, ignoring case; an empty query keeps all. */
export function filterBranches(branches: Branch[], query: string): Branch[] {
  const wanted = query.toLowerCase();
  return branches.filter((branch) => branchLabel(branch).toLowerCase().includes(wanted));
}

/** How a file differs from the diff base; untracked files count as added. */
export type Change = "added" | "modified" | "deleted";
