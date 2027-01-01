import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { indentUnit, syntaxHighlighting } from "@codemirror/language";
import { oneDarkHighlightStyle } from "@codemirror/theme-one-dark";
import { untrack } from "svelte";
import { register } from "../keys/commands";
import { saveNow } from "../session/session.svelte";
import { fontStack, screen, settings } from "../settings/settings.svelte";
import { diffGutter } from "./gutter";
import { languageFor } from "./language";
import { editorSetup } from "./setup";
import { isDirty, lineEnding, type Tab } from "./tabs.svelte";
import { type Unsaved, unsavedIn, type Workspace, workspaces } from "../workspace/workspaces.svelte";

/** The last failed open or save, shown under the editor until the next one succeeds. */
export const editorStatus = $state({ error: "" });

register("file.save", () => void saveActive());
register("tab.close", () => workspaces.active && void closeFocused(workspaces.active));
register("tab.next", () => stepTab(1));
register("tab.previous", () => stepTab(-1));
void listen("quit-requested", () => void quit());

// Cursor, selection and gutter readable on the dark app background; syntax colours from One Dark.
const darkTheme = EditorView.theme(
  {
    "&": { height: "100%" },
    ".cm-scroller": { fontFamily: "var(--mono)", lineHeight: "1.618" },
    ".cm-content": { color: "var(--code-text)", caretColor: "var(--accent)" },
    ".cm-cursor": { borderLeftColor: "var(--accent)" },
    // The long selector outranks CodeMirror's own color for the focused editor.
    "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground": { background: "var(--text-selection)" },
    ".cm-searchMatch": { backgroundColor: "transparent", outline: "1px solid var(--find-match)" },
    ".cm-searchMatch-selected": { backgroundColor: "var(--find-current)", outlineColor: "var(--find-current-outline)" },
    ".cm-selectionMatch": { backgroundColor: "var(--faint-match)" },
    "&.cm-focused .cm-matchingBracket": { backgroundColor: "var(--faint-match)" },
    ".cm-gutters": { background: "var(--bg)", color: "var(--gutter)", border: "none" },
    // See-through, because the selection is drawn behind the line.
    ".cm-activeLine, .cm-activeLineGutter": { background: "color-mix(in srgb, var(--text) 4%, transparent)" },
    // The find bar, styled like the sidebar search.
    ".cm-panels": { background: "var(--panel)", color: "inherit" },
    ".cm-panels.cm-panels-bottom": { borderTop: "1px solid var(--control-border)" },
    ".mite-find": { display: "flex", flexDirection: "column", gap: "4px", padding: "6px", fontSize: "14px" },
    ".mite-find .row": { display: "flex", alignItems: "center", gap: "2px" },
    ".mite-find input": {
      width: "320px",
      minWidth: "0",
      padding: "4px 6px",
      border: "1px solid var(--control-border)",
      borderRadius: "4px",
      color: "inherit",
      font: "inherit",
      background: "var(--bg)",
      outline: "none",
    },
    ".mite-find button": {
      minWidth: "28px",
      padding: "3px 6px",
      border: "1px solid transparent",
      borderRadius: "4px",
      color: "inherit",
      font: "inherit",
      background: "none",
      cursor: "default",
    },
    ".mite-find button.text": { borderColor: "var(--control-border)" },
    '.mite-find button[aria-pressed="true"]': { borderColor: "var(--accent)", background: "var(--selection)" },
    ".mite-find .count": { minWidth: "90px", padding: "0 6px", color: "var(--dim)", fontSize: "12px" },
  },
  { dark: true },
);
const highlighting = syntaxHighlighting(oneDarkHighlightStyle);
const readOnly = [EditorState.readOnly.of(true), EditorView.editable.of(false)];

// Font, font size and indentation follow the settings, in open tabs too.
const fromSettings = new Compartment();

function settingsExtensions() {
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

$effect.root(() => {
  $effect(() => {
    const effects = fromSettings.reconfigure(settingsExtensions());
    untrack(() => workspaces.list.forEach((workspace) => workspace.tabs.configure(effects)));
  });
});

/** Opens `path` in an editor tab of `workspace`, or focuses its tab when it is already open there; with a
 *  1-based `line` (and `column`), the cursor goes there. A `preview` tab is replaced by the next one. */
export async function openFile(workspace: Workspace, path: string, line?: number, preview = false, column?: number) {
  screen.shown = false;
  const { tabs } = workspace;
  // The file is back since its committed text was opened: the tab gives way to the file itself.
  const deleted = workspace.changes.get(path) === "deleted";
  if (!deleted && tabs.list.some((tab) => tab.path === path && tab.deleted)) tabs.close(path);
  if (!tabs.focus(path)) await load(workspace, path, deleted, preview, ++tabs.picks);
  else if (!preview) tabs.keep(path);
  if (line) tabs.reveal(path, line, column);
}

const inFolder = (workspace: Workspace, path: string) => path.startsWith(`${workspace.root}/`);

/** `path` as dialogs name it: from the folder, or whole when it lies outside. */
const nameIn = (workspace: Workspace, path: string) =>
  inFolder(workspace, path) ? path.slice(workspace.root.length + 1) : path;

/** Opening a file above this asks first: the editor gets slow enough to seem frozen. */
const LARGE_FILE = 10 * 1024 * 1024;

async function load(workspace: Workspace, path: string, deleted: boolean, preview: boolean, pick: number) {
  await report(async () => {
    if (!deleted && !(await confirmSize(workspace, path))) return;
    // The language pack loads before the state exists, so every tab is highlighted from its first frame.
    const text = deleted ? committedText(workspace, path) : invoke<string>("read_file", { path });
    const [doc, language] = await Promise.all([text, languageFor(path)?.load()]);
    // Overtaken by a later pick: a preview is dropped, a kept tab is added without taking the focus.
    const overtaken = pick !== workspace.tabs.picks;
    if (preview && overtaken) return;
    const shown = workspace.tabs.activePath;
    const marks = deleted ? readOnly : diffGutter;
    const configured = fromSettings.of(settingsExtensions());
    const extensions = [editorSetup, marks, darkTheme, highlighting, language ?? [], configured];
    const state = EditorState.create({ doc, extensions });
    workspace.tabs.open(path, state, deleted, preview, lineEnding(doc));
    if (overtaken && shown) workspace.tabs.activePath = shown;
    if (!deleted) void loadBase(workspace, path);
  });
}

/** Whether `path` may be read: it is small enough, or the user opens it anyway. */
async function confirmSize(workspace: Workspace, path: string): Promise<boolean> {
  const size = await invoke<number>("file_size", { path });
  if (size <= LARGE_FILE) return true;
  const name = nameIn(workspace, path);
  return invoke<boolean>("ask_large", { name, megabytes: Math.round(size / 1024 / 1024) });
}

async function committedText(workspace: Workspace, path: string): Promise<string> {
  const text = await invoke<string | null>("base_text", { path: workspace.root, file: path, base: workspace.baseRev });
  if (text === null) throw `No committed version of ${path.slice(workspace.root.length + 1)}`;
  return text;
}

/** Rereads the committed text behind the gutter marks of every tab of `workspace`. */
export async function refreshBases(workspace: Workspace) {
  const tabs = workspace.tabs.list.filter((tab) => !tab.deleted);
  await Promise.all(tabs.map((tab) => loadBase(workspace, tab.path)));
}

async function loadBase(workspace: Workspace, path: string) {
  // A file outside the folder has no diff base here.
  if (!inFolder(workspace, path)) return;
  const call = (workspace.baseCalls.get(path) ?? 0) + 1;
  workspace.baseCalls.set(path, call);
  try {
    const args = { path: workspace.root, file: path, base: workspace.baseRev };
    const base = await invoke<string | null>("base_text", args);
    if (call === workspace.baseCalls.get(path)) workspace.tabs.setBase(path, base);
  } catch (error) {
    editorStatus.error = String(error);
  }
}

let reloads = Promise.resolve();

/** Brings `workspace`'s tabs under the changed `paths` (a folder covers its files) up to date with the disk.
 *  Batches run one after another, so conflict dialogs never stack. A success leaves a shown error in place. */
export function reloadChanged(workspace: Workspace, paths: string[]) {
  reloads = reloads
    .then(() => reloadTabs(workspace, paths))
    .catch((error) => {
      editorStatus.error = String(error);
    });
}

async function reloadTabs(workspace: Workspace, paths: string[]) {
  const { tabs } = workspace;
  const under = (tab: Tab) => paths.some((path) => tab.path === path || tab.path.startsWith(`${path}/`));
  const changed = tabs.list.filter((tab) => !tab.deleted && under(tab));
  // The first clean file that can't be read; thrown at the end, so the other tabs are still reread.
  let failure: unknown;
  for (const tab of changed) {
    const { path } = tab;
    let text: string;
    try {
      text = await readBetweenSaves(path);
    } catch (error) {
      // Stale before anything is awaited, so a save meanwhile asks first.
      tabs.markStale(path);
      // An edited tab keeps its text and counts as unsaved; a clean one closes if its file is deleted.
      const exists = await invoke<boolean>("path_exists", { path });
      if (isDirty(tab)) tabs.markGone(path);
      else if (exists) failure ??= `${path.slice(workspace.root.length + 1)}: ${error}`;
      else tabs.close(path);
      if (exists && isDirty(tab)) tabs.markStale(path); // markGone cleared it
      continue;
    }
    if (tabs.reload(path, text) !== "conflict") continue;
    const name = path.slice(workspace.root.length + 1);
    if (await invoke<boolean>("ask_reload", { name })) tabs.replace(path, text);
    // Keeping the edits notes the disk text, so only the next change on disk asks again.
    else tabs.markSaved(path, tab.state.toText(text));
  }
  if (failure) throw failure;
}

/** The text of `path`, reread when a save ran meanwhile: a file being written reads as empty or cut off. */
async function readBetweenSaves(path: string): Promise<string> {
  let before: Promise<unknown>;
  let text: string | undefined;
  do {
    before = writes;
    await before;
    try {
      text = await invoke<string>("read_file", { path });
    } catch (error) {
      // Cut off inside a character, the file can't be read at all.
      if (before === writes) throw error;
    }
  } while (before !== writes);
  return text!;
}

async function saveActive() {
  const workspace = workspaces.active;
  const tab = workspace?.tabs.active;
  if (workspace && tab && !tab.deleted) await report(() => save(workspace, tab));
}

/** Closes the tab for `path` in `workspace`; unsaved edits ask save, discard or cancel first. */
export async function closeTab(workspace: Workspace, path: string) {
  const tabs = workspace.tabs.list.filter((tab) => tab.path === path);
  if (tabs.length && (await confirmClose(unsavedIn(workspace, tabs)))) workspace.tabs.close(path);
}

/** Closes what has the main area: the settings screen, else the focused terminal while the terminals show, else
 *  the focused editor tab. */
export async function closeFocused(workspace: Workspace) {
  const { terminals, tabs } = workspace;
  if (screen.shown) screen.shown = false;
  else if (terminals.shown) {
    if (terminals.activeKey !== null) terminals.close(terminals.activeKey);
  } else if (tabs.activePath) await closeTab(workspace, tabs.activePath);
}

function stepTab(delta: 1 | -1) {
  screen.shown = false;
  workspaces.active?.stepTab(delta);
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
    if (!(await confirmClose(workspaces.unsaved()))) return;
    await saveNow();
    // Quitting during a write would leave the file empty or cut off.
    await writes;
    await invoke("quit");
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
    const relative = nameIn(workspace, tab.path);
    return severalFolders && inFolder(workspace, tab.path) ? `${folder}/${relative}` : relative;
  });
  const choice = await invoke<"save" | "discard" | "cancel">("ask_unsaved", { names });
  if (choice !== "save") return choice === "discard";
  return report(async () => {
    for (const [index, { workspace, tab }] of unsaved.entries()) {
      // A refused overwrite cancels the close.
      if (!(await save(workspace, tab, names[index]))) return false;
    }
  });
}

/** The last save's write. Writes run one at a time: two at once can leave the file mixed. */
let writes: Promise<unknown> = Promise.resolve();

/** Writes the tab's text to its file; a stale tab asks first, calling it `name`. False when the overwrite was
 *  refused. */
async function save(workspace: Workspace, tab: Tab, name = nameIn(workspace, tab.path)) {
  if (tab.stale && !(await invoke<boolean>("ask_overwrite", { name }))) return false;
  const { path } = tab;
  const doc = tab.state.doc;
  const contents = doc.sliceString(0, doc.length, tab.eol);
  const write = writes.then(() => invoke("write_file", { path, contents }));
  // A failed write is its caller's to report; the next one still runs.
  writes = write.catch(() => {});
  await write;
  workspace.tabs.markSaved(path, doc);
  return true;
}

/** Runs `action`, showing its error in `editorStatus`; true when it succeeded. An action returning false was
 *  refused: that is no success, and a shown error stays. */
async function report(action: () => Promise<unknown>): Promise<boolean> {
  try {
    if ((await action()) === false) return false;
    editorStatus.error = "";
    return true;
  } catch (error) {
    editorStatus.error = String(error);
    return false;
  }
}
