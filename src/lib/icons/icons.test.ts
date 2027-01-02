import { expect, test } from "vitest";
import { iconFor } from "./icons";

const urls = import.meta.glob<string>("./*.svg", { query: "?url", import: "default", eager: true });
const url = (icon: string) => urls[`./${icon}.svg`];

test.each([
  ["Dockerfile", "docker"],
  ["Foo.kt", "kotlin"],
  ["a.d.ts", "typescript"],
  ["build.gradle.kts", "gradle"],
  ["pnpm-lock.yaml", "lock"],
  ["README.MD", "markdown"],
  [".env", "settings"],
  ["Makefile", "makefile"],
  ["GNUmakefile", "makefile"],
  ["rules.mk", "makefile"],
  [".gitattributes", "git"],
  [".git-blame-ignore-revs", "git"],
  [".gitmodules", "git"],
  [".prettierrc", "prettier"],
  [".prettierrc.json", "prettier"],
  [".prettierignore", "prettier"],
  ["prettier.config.mjs", "prettier"],
  ["logo.svg", "image"],
  ["texture.BMP", "image"],
  ["hit.ogg", "audio"],
  ["clip.mov", "video"],
  ["manual.pdf", "pdf"],
  ["unknown.zzz", "file"],
  ["constructor", "file"],
])("%s gets the %s icon", (name, icon) => {
  expect(iconFor(name, false)).toBe(url(icon));
});

test("folders show whether they are open", () => {
  expect(iconFor("src", true)).toBe(url("folder"));
  expect(iconFor("src", true, true)).toBe(url("folder-open"));
});
