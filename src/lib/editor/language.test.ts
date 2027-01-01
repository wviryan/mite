import { EditorState } from "@codemirror/state";
import { expect, test } from "vitest";
import { languageFor, languageForFence } from "./language";

test("picks the language from the file name", () => {
  expect(languageFor("/src/main.ts")?.name).toBe("TypeScript");
  expect(languageFor("/src/Main.kt")?.name).toBe("Kotlin");
  expect(languageFor("/src/Main.java")?.name).toBe("Java");
  expect(languageFor("/src/App.svelte")?.name).toBe("Svelte");
});

test("an unknown extension has no language", () => {
  expect(languageFor("/notes.xyz")).toBeNull();
});

test.each([
  ["/x/Dockerfile", "Dockerfile"],
  ["/x/Dockerfile.dev", "Dockerfile"],
  ["/x/CMakeLists.txt", "CMake"],
  ["/x/.gitconfig", "Properties files"],
  ["/x/.git/config", "Properties files"],
  ["/x/.editorconfig", "Properties files"],
  ["/x/.zshrc", "Shell"],
  ["/x/.env.example", "Shell"],
  ["/x/completions.zsh", "Shell"],
  ["/x/.mailmap", "Shell"],
  ["/x/Cargo.lock", "TOML"],
  ["/x/rust-toolchain", "TOML"],
  ["/x/.prettierrc", "JSON"],
  ["/x/Info.plist", "XML"],
  ["/x/mite.entitlements", "XML"],
  ["/x/tsconfig.app.json", "JSONC"],
  ["/x/.vscode/settings.json", "JSONC"],
  ["/x/package.json", "JSON"],
  ["/x/Makefile", "Makefile"],
  ["/x/GNUmakefile", "Makefile"],
  ["/x/rules.mk", "Makefile"],
  ["/x/Makefile.am", "Makefile"],
  ["/x/Makefile.toml", "TOML"],
  ["/x/makefile.ts", "TypeScript"],
  ["/x/makefile.md", "Markdown"],
  ["/x/Dockerfile.dockerignore", "Git Ignore"],
  ["/x/.gitignore", "Git Ignore"],
  ["/x/.dockerignore", "Git Ignore"],
  ["/x/.worktreeinclude", "Git Ignore"],
  ["/x/.git/info/exclude", "Git Ignore"],
  ["/x/.gitattributes", "Git Attributes"],
  ["/x/.git/COMMIT_EDITMSG", "Git Commit"],
  ["/x/.git/MERGE_MSG", "Git Commit"],
  ["/x/.git/TAG_EDITMSG", "Git Commit"],
  ["/x/.git/rebase-merge/git-rebase-todo", "Git Rebase"],
])("%s is %s", (path, name) => {
  expect(languageFor(path)?.name).toBe(name);
});

test("JSONC takes comments and trailing commas without parse errors", async () => {
  const support = await languageFor("/x/tsconfig.json")!.load();
  const tree = support.language.parser.parse('// a\n{ "b": [1,], /* c */ }\n');
  const errors: number[] = [];
  tree.iterate({ enter: (node) => void (node.type.isError && errors.push(node.from)) });
  expect(errors).toEqual([]);
});

test.each([
  ["#!/bin/sh\necho", "Shell"],
  ["#! /usr/local/bin/bash -e\n", "Shell"],
  ["#!/usr/bin/env zsh\r\n", "Shell"],
  ["#!/usr/bin/env python3\n", "Python"],
  ["#!/usr/bin/python", "Python"],
  ["#!/usr/bin/env -S node --no-warnings\n", "JavaScript"],
  ["#!/usr/bin/ruby\n", "Ruby"],
  ["#!/usr/bin/perl -w\n", "Perl"],
])("a script starting %j is %s", (text, name) => {
  expect(languageFor("/x/gradlew", text)?.name).toBe(name);
});

test.each(["echo\n#!/bin/sh\n", "#!/usr/bin/awk -f\n", "#!\nsh\n"])("a file starting %j has no language", (text) => {
  expect(languageFor("/x/pre-commit", text)).toBeNull();
});

test("a name match wins over the #! line", () => {
  expect(languageFor("/x/tool.py", "#!/bin/sh\n")?.name).toBe("Python");
  expect(languageFor("/x/.env", "#!/usr/bin/env node\n")?.name).toBe("Shell");
});

test.each([
  ["ts", "TypeScript"],
  ["rust", "Rust"],
  ["rs", "Rust"],
  ["sh", "Shell"],
  ["ts title", "TypeScript"],
  ["make", "Makefile"],
  ["gitignore", "Git Ignore"],
])("a code block marked %j is %s", (info, name) => {
  expect(languageForFence(info)?.name).toBe(name);
});

test("a code block marked with an unknown name has no language", () => {
  expect(languageForFence("nope")).toBeNull();
});

test("a Markdown file colours its code blocks", async () => {
  const description = languageFor("/x/README.md")!;
  expect(description.name).toBe("Markdown");
  const { language } = await description.load();
  await languageForFence("ts")!.load();
  const tree = language.parser.parse("```ts\nconst a = 1;\n```\n");
  expect(tree.resolveInner(7, 1).name).toBe("const");
});

test.each(["Makefile", ".gitignore", ".gitattributes", "COMMIT_EDITMSG", "git-rebase-todo"])(
  "comments in %s start with #",
  async (name) => {
    const support = await languageFor(`/x/${name}`)!.load();
    const state = EditorState.create({ extensions: support });
    expect(state.languageDataAt("commentTokens", 0)).toEqual([{ line: "#" }]);
  },
);
