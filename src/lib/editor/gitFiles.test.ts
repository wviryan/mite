import { expect, test } from "vitest";
import { gitAttributes, gitIgnore } from "./gitFiles";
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
