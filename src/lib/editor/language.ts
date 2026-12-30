import { LanguageDescription } from "@codemirror/language";
import { languages } from "@codemirror/language-data";

/** The language pack for a file, by name or extension; null when none matches. */
export function languageFor(path: string): LanguageDescription | null {
  return LanguageDescription.matchFilename(languages, path);
}
