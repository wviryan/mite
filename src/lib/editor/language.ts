import { LanguageDescription, LanguageSupport } from "@codemirror/language";
import { languages } from "@codemirror/language-data";

// Svelte isn't in CodeMirror's list.
const svelte = LanguageDescription.of({
  name: "Svelte",
  extensions: ["svelte"],
  load: async () => (await import("@replit/codemirror-lang-svelte")).svelte() as LanguageSupport,
});
const known = [...languages, svelte];

/** The language pack for a file, by name or extension; null when none matches. */
export function languageFor(path: string): LanguageDescription | null {
  return LanguageDescription.matchFilename(known, path);
}
