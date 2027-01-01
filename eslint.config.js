import js from "@eslint/js";
import prettier from "eslint-config-prettier";
import svelte from "eslint-plugin-svelte";
import { defineConfig, globalIgnores } from "eslint/config";
import globals from "globals";
import ts from "typescript-eslint";
import svelteConfig from "./svelte.config.js";

// The layers of src/README.md, enforced on relative imports. Every area folder sits directly under src/lib.
const app = ["app", "session"];
const features = ["tree", "search", "quickopen", "terminal"];
const core = ["editor", "git", "workspace", "settings", "keys", "icons"];
const helpers = ["ui", "fonts"];

const inAreas = (areas) => areas.map((area) => `src/lib/${area}/**`);
const forbid = (regex, message) => ({
  "no-restricted-imports": ["error", { patterns: [{ regex, message, caseSensitive: true }] }],
});
const into = (areas) => `^(\\.\\./)+(${areas.join("|")})(/|$)`;

export default defineConfig(
  globalIgnores(["dist/", "src-tauri/", ".local/", ".claude/", "scripts/smoke/"]),
  js.configs.recommended,
  ts.configs.recommended,
  svelte.configs.recommended,
  prettier,
  svelte.configs.prettier,
  {
    languageOptions: { globals: globals.browser },
    // A leading underscore marks a parameter that is only there for its type.
    rules: { "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }] },
  },
  { files: ["*.config.js", "scripts/bench/*.js", "scripts/make/*.js"], languageOptions: { globals: globals.node } },
  {
    files: ["**/*.svelte", "**/*.svelte.ts"],
    languageOptions: { parserOptions: { parser: ts.parser, extraFileExtensions: [".svelte"], svelteConfig } },
  },
  {
    files: inAreas(core),
    rules: forbid(into([...features, ...app]), "Core areas may not import features or the app layer."),
  },
  // The workspace model holds each feature's state: its logic files may import theirs, never their components.
  {
    files: ["src/lib/workspace/*.ts"],
    rules: forbid(
      `${into(app)}|${into(features)}([^/]*/)*[A-Z]\\w*\\.svelte$`,
      "The workspace model may import features' logic files only, never components or the app layer.",
    ),
  },
  // A feature's own files are imported with "./", so any "../<feature>" is another feature.
  {
    files: inAreas(features),
    rules: forbid(into([...features, ...app]), "Features may not import each other or the app layer."),
  },
  {
    files: inAreas(helpers),
    rules: forbid(into([...core, ...features, ...app]), "Helpers may not import anything above them."),
  },
);
