import { invoke } from "@tauri-apps/api/core";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { syntaxHighlighting } from "@codemirror/language";
import { oneDarkHighlightStyle } from "@codemirror/theme-one-dark";
import { register } from "../keys/commands";
import { languageFor } from "./language";
import { editorSetup } from "./setup";
import { dirtyTabs, type Tab, type Tabs } from "./tabs.svelte";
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
  if (tabs && tab) await report(() => save(tabs, tab));
}

/** Closes the tab for `path` in `workspace`; unsaved edits ask save, discard or cancel first. */
export async function closeTab(workspace: Workspace, path: string) {
  const tab = workspace.tabs.list.find((tab) => tab.path === path);
  if (tab && (await confirmClose(workspace, [tab]))) workspace.tabs.close(path);
}

/** Closes `workspace`, asking once for all its tabs with unsaved edits. */
export async function closeWorkspace(workspace: Workspace) {
  if (await confirmClose(workspace, workspace.tabs.list)) workspaces.close(workspace.root);
}

/** Whether `tabs` may close: none dirty, the user discards, or every dirty one saved. */
async function confirmClose(workspace: Workspace, tabs: Tab[]): Promise<boolean> {
  const dirty = dirtyTabs(tabs);
  if (dirty.length === 0) return true;
  const names = dirty.map((tab) => tab.path.slice(workspace.root.length + 1));
  const choice = await invoke<"save" | "discard" | "cancel">("ask_unsaved", { names });
  if (choice !== "save") return choice === "discard";
  return report(async () => {
    for (const tab of dirty) await save(workspace.tabs, tab);
  });
}

async function save(tabs: Tabs, tab: Tab) {
  const { path } = tab;
  const doc = tab.state.doc;
  await invoke("write_file", { path, contents: doc.toString() });
  tabs.markSaved(path, doc);
}

/** Runs `action`, showing its error in `editorStatus`; true when it succeeded. */
async function report(action: () => Promise<void>): Promise<boolean> {
  try {
    await action();
    editorStatus.error = "";
    return true;
  } catch (error) {
    editorStatus.error = String(error);
    return false;
  }
}
