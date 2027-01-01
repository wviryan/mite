import { expect, test } from "vitest";
import { baseLabel, filterBranches, filterCommits } from "./git";

test("names a base commit by its subject, HEAD marked as such", () => {
  const commit = { hash: "a1b2c3d4e5", short: "a1b2c3d", subject: "Fix tabs" };

  expect(baseLabel({ ...commit, kind: "head" })).toBe("HEAD\u2002·\u2002Fix tabs");
  expect(baseLabel({ ...commit, kind: "commit" })).toBe("Fix tabs");
});

test("names a base commit without a subject by its short hash", () => {
  const commit = { hash: "a1b2c3d4e5", short: "a1b2c3d", subject: "" };

  expect(baseLabel({ ...commit, kind: "head" })).toBe("HEAD\u2002·\u2002a1b2c3d");
  expect(baseLabel({ ...commit, kind: "commit" })).toBe("a1b2c3d");
});

test("filters the base commits by subject word or hash prefix; an empty query keeps all", () => {
  const commit = (hash: string, subject: string) => ({
    hash,
    short: hash.slice(0, 7),
    subject,
    kind: "commit" as const,
  });
  const commits = [commit("abc1234def", "Add toasts"), commit("9f8e7d6c5b", "Fix the Gear size")];
  const subjects = (query: string) => filterCommits(commits, query).map((c) => c.subject);

  expect(subjects("gear")).toEqual(["Fix the Gear size"]);
  expect(subjects("ABC1234D")).toEqual(["Add toasts"]);
  expect(subjects("1234")).toEqual(["Add toasts"]);
  expect(subjects("7d6c5b")).toEqual([]);
  expect(subjects("")).toEqual(["Add toasts", "Fix the Gear size"]);
});

const branch = (name: string, remote: string | null = null) => ({ name, remote, current: false, worktree: null });

test("filters branches by a word of their label; an empty query keeps all in order", () => {
  const branches = [branch("main"), branch("fix/Gear"), branch("toasts", "origin")];
  const names = (query: string) => filterBranches(branches, query).map((b) => b.name);

  expect(names("gear")).toEqual(["fix/Gear"]);
  expect(names("ORIGIN/to")).toEqual(["toasts"]);
  expect(names("")).toEqual(["main", "fix/Gear", "toasts"]);
});
