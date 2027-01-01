import { Compartment, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { indentUnit, syntaxHighlighting } from "@codemirror/language";
import { oneDarkHighlightStyle } from "@codemirror/theme-one-dark";
import { fontStack, settings } from "../settings/settings.svelte";

// Cursor, selection and gutter readable on the dark app background; syntax colours from One Dark.
export const darkTheme = EditorView.theme(
  {
    "&": { height: "100%" },
    ".cm-scroller": { fontFamily: "var(--mono)", lineHeight: "1.618" },
    ".cm-content": { color: "var(--code-text)", caretColor: "var(--accent)" },
    ".cm-cursor": { borderLeftColor: "var(--accent)" },
    // The long selector outranks CodeMirror's own color for the focused editor.
    "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground": {
      background: "var(--text-selection)",
    },
    ".cm-searchMatch": { backgroundColor: "transparent", outline: "1px solid var(--find-match)" },
    ".cm-searchMatch-selected": { backgroundColor: "var(--find-current)", outlineColor: "var(--find-current-outline)" },
    ".cm-selectionMatch": { backgroundColor: "var(--faint-match)" },
    "&.cm-focused .cm-matchingBracket": { backgroundColor: "var(--faint-match)" },
    ".cm-gutters": { background: "var(--bg)", color: "var(--gutter)", border: "none" },
    // See-through, because the selection is drawn behind the line.
    ".cm-activeLine, .cm-activeLineGutter": { background: "color-mix(in srgb, var(--text) 4%, transparent)" },
    // The panel around the find bar (find.css).
    ".cm-panels": { background: "var(--panel)", color: "inherit" },
    ".cm-panels.cm-panels-bottom": { borderTop: "1px solid var(--control-border)" },
  },
  { dark: true },
);
export const highlighting = syntaxHighlighting(oneDarkHighlightStyle);
export const readOnly = [EditorState.readOnly.of(true), EditorView.editable.of(false)];

// Font, font size and indentation follow the settings, in open tabs too.
export const fromSettings = new Compartment();

export function settingsExtensions() {
  const width = settings["editor.tabWidth"];
  return [
    // The font repeats here so CodeMirror sees a change and measures its characters again.
    EditorView.editorAttributes.of({
      style: `font-size: ${settings["editor.fontSize"]}px; --mono: ${fontStack(settings["code.font"])}`,
    }),
    EditorState.tabSize.of(width),
    indentUnit.of(" ".repeat(width)),
  ];
}
