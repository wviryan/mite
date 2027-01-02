import { mediaKind } from "../editor/media";

// SVGs vendored from Material Icon Theme (MIT, see LICENSE), recolored to one gray.
const urls = import.meta.glob<string>("./*.svg", { query: "?url", import: "default", eager: true });

const byName = new Map([
  ["dockerfile", "docker"],
  ["docker-compose.yml", "docker"],
  [".gitignore", "git"],
  [".gitattributes", "git"],
  [".gitmodules", "git"],
  [".git-blame-ignore-revs", "git"],
  ["makefile", "makefile"],
  ["gnumakefile", "makefile"],
  ["build.gradle.kts", "gradle"],
  ["settings.gradle.kts", "gradle"],
  ["package.json", "json"],
  ["package-lock.json", "lock"],
  ["pnpm-lock.yaml", "lock"],
  ["cargo.toml", "rust"],
]);

const byExtension = new Map(
  Object.entries({
    java: ["java"],
    kotlin: ["kt", "kts"],
    javascript: ["js", "mjs", "cjs", "jsx"],
    typescript: ["ts", "mts", "cts", "tsx"],
    json: ["json"],
    yaml: ["yml", "yaml"],
    markdown: ["md"],
    rust: ["rs"],
    svelte: ["svelte"],
    html: ["html", "htm"],
    css: ["css", "scss"],
    gradle: ["gradle"],
    xml: ["xml"],
    console: ["sh", "bash", "zsh"],
    toml: ["toml"],
    makefile: ["mk"],
    python: ["py"],
    go: ["go"],
    image: ["svg"],
    lock: ["lock"],
    settings: ["env", "properties", "editorconfig"],
    database: ["sql"],
    document: ["txt"],
  }).flatMap(([icon, extensions]) => extensions.map((ext) => [ext, icon] as const)),
);

const prettierConfig = /^(\.prettier(rc(\..+)?|ignore)|prettier\.config\.[cm]?[jt]s)$/;

export function iconFor(name: string, isDir: boolean, open = false): string {
  const lower = name.toLowerCase();
  const icon = isDir
    ? open
      ? "folder-open"
      : "folder"
    : prettierConfig.test(lower)
      ? "prettier"
      : (byName.get(lower) ?? byExtension.get(lower.slice(lower.lastIndexOf(".") + 1)) ?? mediaKind(lower) ?? "file");
  return urls[`./${icon}.svg`];
}
