import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { syntaxHighlighting } from "@codemirror/language";
import { oneDarkHighlightStyle } from "@codemirror/theme-one-dark";
import { register } from "../keys/commands";
import { diffGutter } from "./gutter";
import { languageFor } from "./language";
import { editorSetup } from "./setup";
import { type Tab, type Tabs } from "./tabs.svelte";
import { type Unsaved, unsavedIn, type Workspace, workspaces } from "../workspace/workspaces.svelte";

/** The last failed open or save, shown under the editor until the next one succeeds. */
export const editorStatus = $state({ error: "" });

register("file.save", () => void saveActive());
register("tab.close", () => workspaces.active && void closeFocused(workspaces.active));
void listen("quit-requested", () => void quit());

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

/** Opens `path` in an editor tab of `workspace`, or focuses its tab when it is already open there; with a
 *  1-based `line`, the cursor goes there. */
export async function openFile(workspace: Workspace, path: string, line?: number) {
  const { tabs } = workspace;
  if (!tabs.focus(path)) await load(workspace, path);
  if (line) tabs.reveal(path, line);
}

async function load(workspace: Workspace, path: string) {
  await report(async () => {
    // The language pack loads before the state exists, so every tab is highlighted from its first frame.
    const [doc, language] = await Promise.all([invoke<string>("read_file", { path }), languageFor(path)?.load()]);
    const extensions = [editorSetup, diffGutter, darkTheme, highlighting, language ?? []];
    workspace.tabs.open(path, EditorState.create({ doc, extensions }));
    void loadBase(workspace, path);
  });
}

/** Rereads the committed text behind the gutter marks of every tab of `workspace`. */
export async function refreshBases(workspace: Workspace) {
  await Promise.all(workspace.tabs.list.map((tab) => loadBase(workspace, tab.path)));
}

async function loadBase(workspace: Workspace, path: string) {
  try {
    workspace.tabs.setBase(path, await invoke<string | null>("base_text", { path: workspace.root, file: path }));
  } catch (error) {
    editorStatus.error = String(error);
  }
}

let reloads = Promise.resolve();

/** Brings `workspace`'s tabs under the changed `paths` (a folder covers its files) up to date with the disk.
 *  Batches run one after another, so conflict dialogs never stack. */
export function reloadChanged(workspace: Workspace, paths: string[]) {
  reloads = reloads.then(() => void report(() => reloadTabs(workspace, paths)));
}

async function reloadTabs(workspace: Workspace, paths: string[]) {
  const { tabs } = workspace;
  const changed = tabs.list.filter((tab) => paths.some((path) => tab.path === path || tab.path.startsWith(`${path}/`)));
  for (const tab of changed) {
    const { path } = tab;
    let text: string;
    try {
      text = await invoke<string>("read_file", { path });
    } catch {
      tabs.markGone(path); // deleted or unreadable: the tab keeps its text and counts as unsaved
      continue;
    }
    if (tabs.reload(path, text) !== "conflict") continue;
    const name = path.slice(workspace.root.length + 1);
    if (await invoke<boolean>("ask_reload", { name })) tabs.replace(path, text);
    // Keeping the edits notes the disk text, so only the next change on disk asks again.
    else tabs.markSaved(path, tab.state.toText(text));
  }
}

async function saveActive() {
  const tabs = workspaces.active?.tabs;
  const tab = tabs?.active;
  if (tabs && tab) await report(() => save(tabs, tab));
}

/** Closes the tab for `path` in `workspace`; unsaved edits ask save, discard or cancel first. */
export async function closeTab(workspace: Workspace, path: string) {
  const tabs = workspace.tabs.list.filter((tab) => tab.path === path);
  if (tabs.length && (await confirmClose(unsavedIn(workspace, tabs)))) workspace.tabs.close(path);
}

/** Closes what has the main area: the focused terminal while the terminals show, else the focused editor tab. */
export async function closeFocused(workspace: Workspace) {
  const { terminals, tabs } = workspace;
  if (terminals.shown) {
    if (terminals.activeKey !== null) terminals.close(terminals.activeKey);
  } else if (tabs.activePath) await closeTab(workspace, tabs.activePath);
}

/** Closes `workspace`, asking once for all its tabs with unsaved edits. */
export async function closeWorkspace(workspace: Workspace) {
  if (await confirmClose(unsavedIn(workspace))) workspaces.close(workspace.root);
}

let quitting = false;

/** Quits mite, asking once for the unsaved tabs of every folder; Rust asks on Cmd+Q and window close.
 *  A request while one is still being answered is ignored, so the dialogs don't stack. */
async function quit() {
  if (quitting) return;
  quitting = true;
  try {
    if (await confirmClose(workspaces.unsaved())) await invoke("quit");
  } finally {
    quitting = false;
  }
}

/** Whether the `unsaved` tabs may close: none, the user discards, or every one saved. */
async function confirmClose(unsaved: Unsaved[]): Promise<boolean> {
  if (unsaved.length === 0) return true;
  // Tabs from several folders are named with their folder, so equal relative paths stay apart.
  const severalFolders = new Set(unsaved.map(({ workspace }) => workspace)).size > 1;
  const names = unsaved.map(({ workspace, tab }) => {
    const folder = workspace.root.slice(workspace.root.lastIndexOf("/") + 1);
    const relative = tab.path.slice(workspace.root.length + 1);
    return severalFolders ? `${folder}/${relative}` : relative;
  });
  const choice = await invoke<"save" | "discard" | "cancel">("ask_unsaved", { names });
  if (choice !== "save") return choice === "discard";
  return report(async () => {
    for (const { workspace, tab } of unsaved) await save(workspace.tabs, tab);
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
