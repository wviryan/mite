import { expect, test } from "vitest";
import { gitAttributes, gitCommit, gitIgnore, gitRebase } from "./gitFiles";
import { colors } from "./highlightTesting";

test("an ignore rule colours its negation, wildcards and slashes", () => {
  expect(colors(gitIgnore, "!keep/**/*.log")).toEqual([
    ["!", "keyword"],
    ["/", "operator"],
    ["**", "atom"],
    ["/", "operator"],
    ["*", "atom"],
  ]);
  expect(colors(gitIgnore, "v?.[!0-9]")).toEqual([
    ["?", "atom"],
    ["[!0-9]", "atom"],
  ]);
});

test("a # or ! starts something only at the start of an ignore line", () => {
  expect(colors(gitIgnore, "# *.log\na#b!")).toEqual([["# *.log", "comment"]]);
  expect(colors(gitIgnore, "\\#file\n\\!x\\*")).toEqual([]);
});

test("an attributes line colours its pattern, names, prefixes and values", () => {
  expect(colors(gitAttributes, "*.sh text eol=lf")).toEqual([
    ["*", "atom"],
    ["text", "propertyName"],
    ["eol", "propertyName"],
    ["=", "operator"],
    ["lf", "string"],
  ]);
  expect(colors(gitAttributes, "*.png -diff !eol linguist-language=C++")).toEqual([
    ["*", "atom"],
    ["-", "keyword"],
    ["diff", "propertyName"],
    ["!", "keyword"],
    ["eol", "propertyName"],
    ["linguist-language", "propertyName"],
    ["=", "operator"],
    ["C++", "string"],
  ]);
});

test("an attributes comment may be indented, and an escaped space stays in the pattern", () => {
  expect(colors(gitAttributes, "  # a=b\na\\ b/c -text")).toEqual([
    ["# a=b", "comment"],
    ["/", "operator"],
    ["-", "keyword"],
    ["text", "propertyName"],
  ]);
});

test("a commit message colours its first line and its # lines", () => {
  expect(colors(gitCommit, "Fix #1\n\nbody #2\n# Please enter")).toEqual([
    ["Fix #1", "heading"],
    ["# Please enter", "comment"],
  ]);
  expect(colors(gitCommit, "\nbody\n")).toEqual([]);
  expect(colors(gitCommit, "# only a comment\nbody")).toEqual([["# only a comment", "comment"]]);
});

test("everything after a commit message's scissors line is a comment", () => {
  expect(colors(gitCommit, "s\n# ------------------------ >8 ------------------------\ndiff\n\n+a")).toEqual([
    ["s", "heading"],
    ["# ------------------------ >8 ------------------------", "comment"],
    ["diff", "comment"],
    ["+a", "comment"],
  ]);
});

test("a rebase list colours each command, long or short, and the hash after it", () => {
  expect(colors(gitRebase, "pick 1a2b3c4 add dead code\nf -C 5d6e7f8 tidy\nupdate-ref refs/heads/a")).toEqual([
    ["pick", "keyword"],
    ["1a2b3c4", "atom"],
    ["f", "keyword"],
    ["5d6e7f8", "atom"],
    ["update-ref", "keyword"],
  ]);
});

test("a rebase list colours # lines and no other words", () => {
  expect(colors(gitRebase, "# pick 1a2b3c4\nexec make # all\npicked 1a2b3c4")).toEqual([
    ["# pick 1a2b3c4", "comment"],
    ["exec", "keyword"],
  ]);
});
