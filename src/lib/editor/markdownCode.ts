import type { Language } from "@codemirror/language";
import { oneDarkHighlightStyle } from "@codemirror/theme-one-dark";
import { highlightCode } from "@lezer/highlight";
import { languageForFence } from "./language";

/** `code` cut into `[text, classes]` pieces in the editor's colours; uncoloured pieces have no classes. */
export function colorSpans(code: string, language: Language): [string, string][] {
  const spans: [string, string][] = [];
  highlightCode(
    code,
    language.parser.parse(code),
    oneDarkHighlightStyle,
    (text, classes) => spans.push([text, classes]),
    () => spans.push(["\n", ""]),
  );
  return spans;
}

/** Colours the fenced code blocks under `root` whose language is known. */
export function colorFences(root: HTMLElement) {
  for (const block of root.querySelectorAll('pre code[class^="language-"]')) {
    const description = languageForFence(block.className.slice("language-".length));
    description?.load().then(({ language }) => {
      if (!block.isConnected) return;
      // Text nodes only, never markup: the page can call into Rust.
      const nodes = colorSpans(block.textContent, language).map(([text, classes]) => {
        if (!classes) return text;
        const span = document.createElement("span");
        span.className = classes;
        span.textContent = text;
        return span;
      });
      block.replaceChildren(...nodes);
    });
  }
}
