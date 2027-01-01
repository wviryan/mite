import { StreamLanguage } from "@codemirror/language";
import { classHighlighter, highlightTree } from "@lezer/highlight";
import { expect, test } from "vitest";
import { makefile } from "./makefile";

/** The coloured pieces of `source` as `[text, token]`, neighbours of one colour joined. */
function colors(source: string): [string, string][] {
  const spans: { from: number; to: number; token: string }[] = [];
  const tree = StreamLanguage.define(makefile).parser.parse(source);
  highlightTree(tree, classHighlighter, (from, to, classes) => {
    const token = classes.replaceAll("tok-", "");
    const last = spans.at(-1);
    if (last?.to === from && last.token === token) last.to = to;
    else spans.push({ from, to, token });
  });
  return spans.map(({ from, to, token }) => [source.slice(from, to), token]);
}

test("an assignment colours its name, operator, references and comment", () => {
  expect(colors("CC := gcc # the compiler")).toEqual([
    ["CC", "propertyName"],
    [":=", "operator"],
    ["# the compiler", "comment"],
  ]);
  expect(colors("override CFLAGS+=${EXTRA}")).toEqual([
    ["override", "keyword"],
    ["CFLAGS", "propertyName"],
    ["+=", "operator"],
    ["${EXTRA}", "atom"],
  ]);
});

test("a rule colours its targets and leaves prerequisites plain", () => {
  expect(colors("build test: deps ## help")).toEqual([
    ["build", "labelName"],
    ["test", "labelName"],
    [":", "operator"],
    ["## help", "comment"],
  ]);
  expect(colors(".PHONY: build")).toEqual([
    [".PHONY", "keyword"],
    [":", "operator"],
  ]);
  expect(colors("debug: CFLAGS = -g")).toEqual([
    ["debug", "labelName"],
    [":", "operator"],
    ["CFLAGS", "propertyName"],
    ["=", "operator"],
  ]);
});

test("nested references are one piece, also over a continued line", () => {
  expect(colors("O = $(patsubst %.c,%.o,$(wildcard *.c))")).toContainEqual([
    "$(patsubst %.c,%.o,$(wildcard *.c))",
    "atom",
  ]);
  expect(colors("O = $(sort \\\n  a:b) # c")).toEqual([
    ["O", "propertyName"],
    ["=", "operator"],
    ["$(sort \\", "atom"],
    ["  a:b)", "atom"],
    ["# c", "comment"],
  ]);
});

test("directives are keywords", () => {
  expect(colors("ifeq ($(OS),a:b)\n-include x.mk\nendif")).toEqual([
    ["ifeq", "keyword"],
    ["$(OS)", "atom"],
    ["-include", "keyword"],
    ["endif", "keyword"],
  ]);
});

test("a recipe is coloured as shell, with make references inside strings", () => {
  expect(colors('\t@echo "$(CC) $@" done')).toEqual([
    ["echo", "variableName"],
    ['"', "string"],
    ["$(CC)", "atom"],
    [" ", "string"],
    ["$@", "atom"],
    ['"', "string"],
    ["done", "keyword"],
  ]);
});

test("a colon in a recipe or its continuation is not a target", () => {
  expect(colors("\techo a:b \\\nc:d")).toEqual([["echo", "variableName"]]);
  expect(colors("\ttrue\nc: d")).toContainEqual(["c", "labelName"]);
});

test("a shell comment in a recipe stays a comment past a reference", () => {
  expect(colors("\t# use $(CC) if set")).toEqual([["# use $(CC) if set", "comment"]]);
});
