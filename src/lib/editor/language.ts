import { LanguageDescription, LanguageSupport, StreamLanguage, type LRLanguage } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { gitAttributes, gitCommit, gitIgnore, gitRebase } from "./gitFiles";
import { makefile } from "./makefile";
import { numberedTaskKeymap } from "./numberedTask";

// Svelte isn't in CodeMirror's list.
const svelte = LanguageDescription.of({
  name: "Svelte",
  extensions: ["svelte"],
  load: async () => (await import("@replit/codemirror-lang-svelte")).svelte() as LanguageSupport,
});
// The list's own Markdown leaves code blocks plain.
const markdown = LanguageDescription.of({
  name: "Markdown",
  extensions: ["md", "markdown", "mkd"],
  load: async () => {
    const { language, support } = (await import("@codemirror/lang-markdown")).markdown({
      codeLanguages: languageForFence,
    });
    return new LanguageSupport(language, [support, numberedTaskKeymap]);
  },
});
// JSON with comments and trailing commas: the JavaScript parser reading one expression.
const jsonc = LanguageDescription.of({
  name: "JSONC",
  load: async () => {
    const js = await LanguageDescription.matchLanguageName(languages, "JavaScript", false)!.load();
    return new LanguageSupport((js.language as LRLanguage).configure({ top: "SingleExpression" }));
  },
});
const make = LanguageDescription.of({
  name: "Makefile",
  alias: ["make"],
  extensions: ["mk", "mak"],
  filename: /^(GNU)?[Mm]akefile$/,
  load: async () => new LanguageSupport(StreamLanguage.define(makefile)),
});
const ignore = LanguageDescription.of({
  name: "Git Ignore",
  alias: ["gitignore"],
  // `Dockerfile.dockerignore` and the like: the ignore file of one Dockerfile.
  filename: /^(\.(gitignore|dockerignore|prettierignore|ignore|rgignore|worktreeinclude)|.+\.dockerignore)$/,
  load: async () => new LanguageSupport(StreamLanguage.define(gitIgnore)),
});
const attributes = LanguageDescription.of({
  name: "Git Attributes",
  filename: /^\.gitattributes$/,
  load: async () => new LanguageSupport(StreamLanguage.define(gitAttributes)),
});
const commit = LanguageDescription.of({
  name: "Git Commit",
  filename: /^(COMMIT_EDITMSG|MERGE_MSG|TAG_EDITMSG)$/,
  load: async () => new LanguageSupport(StreamLanguage.define(gitCommit)),
});
const rebase = LanguageDescription.of({
  name: "Git Rebase",
  filename: /^git-rebase-todo$/,
  load: async () => new LanguageSupport(StreamLanguage.define(gitRebase)),
});
const known = [markdown, ...languages, svelte, jsonc, make, ignore, attributes, commit, rebase];

// Names the list misses or gets wrong, matched against the path; these win over extensions.
const aliases: [RegExp, string][] = [
  [/(\/(\.gitconfig|\.gitmodules|\.editorconfig|\.npmrc)|\/\.git\/config)$/, "Properties files"],
  [/\/(\.env(\.[^/]*)?|\.zshrc|\.zprofile|\.zshenv|\.bashrc|\.bash_profile|\.profile)$/, "Shell"],
  [/(\.zsh|\/\.mailmap|\/\.git-blame-ignore-revs)$/, "Shell"],
  [/\/(Cargo\.lock|uv\.lock|poetry\.lock|rust-toolchain)$/, "TOML"],
  [/\/Dockerfile\.(?!dockerignore$)[^/]*$/, "Dockerfile"],
  [/\/\.git\/info\/exclude$/, "Git Ignore"],
  [/\/(\.prettierrc|\.babelrc|\.eslintrc)$/, "JSON"],
  [/\.(plist|entitlements)$/, "XML"],
  [/(\/[tj]sconfig[^/]*\.json|\.jsonc|\/\.vscode\/[^/]*\.json)$/, "JSONC"],
];

const interpreters = new Map([
  ["sh", "Shell"],
  ["bash", "Shell"],
  ["zsh", "Shell"],
  ["python", "Python"],
  ["python3", "Python"],
  ["node", "JavaScript"],
  ["ruby", "Ruby"],
  ["perl", "Perl"],
]);
// The program a `#!` line runs, past its folder and an `env` or `env -S` in front.
const shebang = /^#![ \t]*(?:\S*\/)?(?:env[ \t]+(?:-S[ \t]+)?)?([^\s/]+)(?:\s|$)/;

/** The language pack for a code block, by the first word of its info string: a name, alias or extension. */
export function languageForFence(info: string): LanguageDescription | null {
  const word = info.split(/\s/, 1)[0];
  return (
    LanguageDescription.matchLanguageName(known, word, false) ?? LanguageDescription.matchFilename(known, `x.${word}`)
  );
}

/** The language pack for a file, by name or extension, else by the `#!` line opening `text`; null when none matches. */
export function languageFor(path: string, text = ""): LanguageDescription | null {
  const alias = aliases.find(([pattern]) => pattern.test(path));
  if (alias) return LanguageDescription.matchLanguageName(known, alias[1], false);
  // The list's filename rules are anchored, so they only match a bare name.
  const name = path.slice(path.lastIndexOf("/") + 1);
  const named = LanguageDescription.matchFilename(known, name);
  if (named) return named;
  // `Makefile.am` and the like, once no extension has claimed the name.
  if (/^(GNU)?[Mm]akefile\./.test(name)) return make;
  const interpreter = interpreters.get(shebang.exec(text)?.[1] ?? "");
  return interpreter ? LanguageDescription.matchLanguageName(known, interpreter, false) : null;
}
