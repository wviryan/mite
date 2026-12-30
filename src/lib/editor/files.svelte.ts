import { invoke } from "@tauri-apps/api/core";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { syntaxHighlighting } from "@codemirror/language";
import { oneDarkHighlightStyle } from "@codemirror/theme-one-dark";
import { register } from "../keys/commands";
import { languageFor } from "./language";
import { editorSetup } from "./setup";
import { type Workspace, workspaces } from "../workspace/workspaces.svelte";

/** The last failed open or save, shown under the editor until the next one succeeds. */
export const editorStatus = $state({ error: "" });

register("file.save", () => void saveActive());

// Cursor, selection and gutter readable on the dark app background; syntax colours from One Dark.
const darkTheme = EditorView.theme(
  {
    "&": { height: "100%", fontSize: "13px" },
    ".cm-scroller": { fontFamily: "ui-monospace, Menlo, monospace" },
    ".cm-content": { caretColor: "#e6e6e6" },
    ".cm-cursor": { borderLeftColor: "#e6e6e6" },
    "&.cm-focused .cm-selectionBackground, .cm-selectionBackground": { background: "#264f78" },
    ".cm-gutters": { background: "#1e1e1e", color: "#6e7681", border: "none" },
    ".cm-activeLine, .cm-activeLineGutter": { background: "#2a2d2e" },
  },
  { dark: true },
);
const highlighting = syntaxHighlighting(oneDarkHighlightStyle);

/** Opens `path` in an editor tab of `workspace`, or focuses its tab when it is already open there. */
export async function openFile(workspace: Workspace, path: string) {
  const { tabs } = workspace;
  if (tabs.focus(path)) return;
  await report(async () => {
    // The language pack loads before the state exists, so every tab is highlighted from its first frame.
    const [doc, language] = await Promise.all([invoke<string>("read_file", { path }), languageFor(path)?.load()]);
    const extensions = [editorSetup, darkTheme, highlighting, language ?? []];
    tabs.open(path, EditorState.create({ doc, extensions }));
  });
}

async function saveActive() {
  const tabs = workspaces.active?.tabs;
  const tab = tabs?.active;
  if (!tabs || !tab) return;
  const { path } = tab;
  const doc = tab.state.doc;
  await report(async () => {
    await invoke("write_file", { path, contents: doc.toString() });
    tabs.markSaved(path, doc);
  });
}

async function report(action: () => Promise<void>) {
  try {
    await action();
    editorStatus.error = "";
  } catch (error) {
    editorStatus.error = String(error);
  }
}
