/** The folder's checked-out branch and short commit hash; the branch is null when detached, which shows the commit. */
export type BranchInfo = { branch: string | null; head: string };

/** A commit the folder can compare against, as listed by git. */
export type BaseCommit = { hash: string; short: string; subject: string; kind: "head" | "commit" };

/** The picked diff base; HEAD follows the repository, a commit stays pinned. */
export type BaseChoice = { kind: "head" } | { kind: "commit"; hash: string };

/** A commit as the diff base is named, HEAD's marked as such; en spaces keep the mark apart, as HTML collapses plain ones. */
export function baseLabel({ kind, short, subject }: BaseCommit): string {
  return `${kind === "head" ? "HEAD\u2002·\u2002" : ""}${subject || short}`;
}

/** The commits whose hash or subject matches `query`, ignoring case; an empty query keeps all. */
export function filterCommits(commits: BaseCommit[], query: string): BaseCommit[] {
  const wanted = query.toLowerCase();
  return commits.filter(
    ({ hash, short, subject }) =>
      short.includes(wanted) || hash.startsWith(wanted) || subject.toLowerCase().includes(wanted),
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
