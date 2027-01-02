import { EditorState } from "@codemirror/state";
import { untrack } from "svelte";
import { register } from "../keys/commands";
import { screen } from "../settings/settings.svelte";
import {
  askLarge,
  askOverwrite,
  askReload,
  askUnsaved,
  checkBaseIsBinary,
  checkIsBinary,
  listCommitLines,
  readBaseText,
  readFileSize,
  readFileStamp,
  checkPathExists,
  readFile,
  writeFile,
} from "./api";
import { diffGutter } from "./gutter";
import { languageFor } from "./language";
import { mediaKind } from "./media";
import { editorSetup } from "./setup";
import { darkTheme, fromSettings, highlighting, readOnly, settingsExtensions } from "./theme";
import { wrapLines } from "./wrap";
import { isDirty, lineEnding, type Tab } from "./tabs.svelte";
import { baseName, relativeTo } from "../workspace/paths";
import { type Unsaved, unsavedIn, type Workspace, workspaces } from "../workspace/workspaces.svelte";

/** The last failed open or save, shown under the editor until the next one succeeds. */
export const editorStatus = $state({ error: "" });

register("file.save", () => void saveActive());
register("tab.close", () => workspaces.active && void closeFocused(workspaces.active));
register("tab.next", () => stepTab(1));
register("tab.previous", () => stepTab(-1));

// Open tabs take up font, font size and indentation changes too.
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
  if (tabs.list.some((tab) => tab.path === path && tab.deleted) && (await checkPathExists(path))) tabs.close(path);
  if (!tabs.focus(path)) await load(workspace, path, preview, ++tabs.picks);
  else if (!preview) tabs.keep(path);
  if (line) tabs.reveal(path, line, column);
}

const inFolder = (workspace: Workspace, path: string) => path.startsWith(`${workspace.root}/`);

/** `path` as dialogs and quick open name it: from the folder, or whole when it lies outside. */
export const nameIn = (workspace: Workspace, path: string) =>
  inFolder(workspace, path) ? relativeTo(path, workspace.root) : path;

/** Opening a file above this asks first: the editor gets slow enough to seem frozen. */
const LARGE_FILE = 10 * 1024 * 1024;

async function load(workspace: Workspace, path: string, preview: boolean, pick: number) {
  await report(async () => {
    // Only a changed file can have a deleted row: one that is gone from disk opens at its committed text.
    const deleted = workspace.git.changeOf(path) !== undefined && !(await checkPathExists(path));
    // A media or other binary file is never read as text.
    const media = deleted ? await deletedAs(workspace, path) : await shownAs(path);
    if (!deleted && !media && !(await confirmSize(workspace, path))) return;
    // The language pack loads before the state exists, so every tab is highlighted from its first frame.
    const doc = media ? "" : await (deleted ? committedText(workspace, path) : readFile(path));
    // A `#!` line fits well within the start of the text.
    const language = await languageFor(path, doc.slice(0, 200))?.load();
    // Overtaken by a later pick: a preview is dropped, a kept tab is added without taking the focus.
    const overtaken = pick !== workspace.tabs.picks;
    if (preview && overtaken) return;
    const shown = workspace.tabs.activePath;
    const marks = deleted ? readOnly : diffGutter;
    const configured = fromSettings.of(settingsExtensions());
    const extensions = media
      ? readOnly
      : [editorSetup, wrapLines, marks, darkTheme, highlighting, language ?? [], configured];
    const state = EditorState.create({ doc, extensions });
    workspace.tabs.open(path, state, deleted, preview, lineEnding(doc), media);
    if (overtaken && shown) workspace.tabs.activePath = shown;
    if (!deleted && !media) void loadBase(workspace, path);
    if (media && !deleted) workspace.tabs.setStamp(path, await readFileStamp(path));
  });
}

/** What the media tab for `path` shows, undefined for a text file. A media file gone from disk counts as text, so
 *  reading it fails as for any file. */
async function shownAs(path: string): Promise<Tab["media"]> {
  const kind = mediaKind(path);
  if (kind) return (await checkPathExists(path)) ? kind : undefined;
  return (await checkIsBinary(path)) ? "binary" : undefined;
}

/** What the tab for the deleted `path` shows: the "binary" placeholder for a media file or committed bytes that
 *  aren't text, undefined for its committed text. */
async function deletedAs(workspace: Workspace, path: string): Promise<Tab["media"]> {
  const binary = mediaKind(path) || (await checkBaseIsBinary(workspace.root, path, workspace.git.goneRev(path)));
  return binary ? "binary" : undefined;
}

/** Whether `path` may be read: it is small enough, or the user opens it anyway. */
async function confirmSize(workspace: Workspace, path: string): Promise<boolean> {
  const size = await readFileSize(path);
  if (size <= LARGE_FILE) return true;
  const name = nameIn(workspace, path);
  return askLarge(name, Math.round(size / 1024 / 1024));
}

async function committedText(workspace: Workspace, path: string): Promise<string> {
  const text = await readBaseText(workspace.root, path, workspace.git.goneRev(path));
  if (text === null) throw `No committed version of ${nameIn(workspace, path)}`;
  return text;
}

/** Rereads the committed text behind the gutter marks of every tab of `workspace`. */
export async function refreshBases(workspace: Workspace) {
  const tabs = workspace.tabs.list.filter((tab) => !tab.deleted && !tab.media);
  await Promise.all(tabs.map((tab) => loadBase(workspace, tab.path)));
}

async function loadBase(workspace: Workspace, path: string) {
  // A file outside the folder has no diff base here.
  if (!inFolder(workspace, path)) return;
  const call = (workspace.git.baseCalls.get(path) ?? 0) + 1;
  workspace.git.baseCalls.set(path, call);
  try {
    const lines = await commitLines(workspace, path);
    const base = lines ? null : await readBaseText(workspace.root, path, workspace.git.baseRev);
    if (call === workspace.git.baseCalls.get(path)) workspace.tabs.setBase(path, base, lines);
  } catch (error) {
    editorStatus.error = String(error);
  }
}

/** With a commit's changes alone, the lines of the tab for `path` that commit wrote, unsaved edits included; none
 *  when every line blames to it, in a shallow clone's first commit. Null otherwise. */
async function commitLines(workspace: Workspace, path: string): Promise<number[] | null> {
  const commit = workspace.git.commitAlone;
  const tab = workspace.tabs.list.find((tab) => tab.path === path);
  if (!commit || !tab) return null;
  if (commit.parent === commit.hash) return [];
  const { doc } = tab.state;
  return listCommitLines(workspace.root, path, commit.hash, doc.sliceString(0, doc.length, tab.eol));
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
    // A folder's change covers its files, so a media tab reloads only when its own file's stamp moved.
    if (tab.media) {
      if (!(await checkPathExists(path))) tabs.close(path);
      else
        await readFileStamp(path).then(
          (stamp) => tabs.setStamp(path, stamp),
          (error) => (failure ??= error),
        );
      continue;
    }
    let text: string;
    try {
      text = await readBetweenSaves(path);
    } catch (error) {
      // Stale before anything is awaited, so a save meanwhile asks first.
      tabs.markStale(path);
      // An edited tab keeps its text and counts as unsaved; a clean one closes if its file is deleted.
      const exists = await checkPathExists(path);
      if (isDirty(tab)) tabs.markGone(path, exists);
      else if (exists) failure ??= error;
      else tabs.close(path);
      continue;
    }
    if (tabs.reload(path, text) !== "conflict") continue;
    if (await askReload(nameIn(workspace, path))) tabs.replace(path, text);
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
      text = await readFile(path);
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
  if (workspace && tab && !tab.deleted && !tab.media) await report(() => save(workspace, tab));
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

/** Whether the `unsaved` tabs may close: none, the user discards, or every one saved. */
export async function confirmClose(unsaved: Unsaved[]): Promise<boolean> {
  if (unsaved.length === 0) return true;
  // Tabs from several folders are named with their folder, so equal relative paths stay apart.
  const severalFolders = new Set(unsaved.map(({ workspace }) => workspace)).size > 1;
  const names = unsaved.map(({ workspace, tab }) => {
    const folder = baseName(workspace.root);
    const relative = nameIn(workspace, tab.path);
    return severalFolders && inFolder(workspace, tab.path) ? `${folder}/${relative}` : relative;
  });
  const choice = await askUnsaved(names);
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

/** Settles once every write started so far has ended. */
export const writesDone = (): Promise<unknown> => writes;

/** Whether saving the tab for `path`, a file outside the folder, would overwrite a change on disk that no watcher
 *  reports. Takes that change into a clean tab. A deleted file has nothing to lose. */
async function changedOutside(workspace: Workspace, path: string): Promise<boolean> {
  try {
    return workspace.tabs.reload(path, await readBetweenSaves(path)) === "conflict";
  } catch {
    return checkPathExists(path);
  }
}

/** Writes the tab's text to its file; a stale tab, or one whose file changed unseen, asks first, calling it
 *  `name`. False when the overwrite was refused. */
async function save(workspace: Workspace, tab: Tab, name = nameIn(workspace, tab.path)) {
  const { path } = tab;
  // Only an outside file waits here: inside the folder, the text is taken the moment save is asked for.
  const changed = !inFolder(workspace, path) && (await changedOutside(workspace, path));
  if ((changed || tab.stale) && !(await askOverwrite(name))) return false;
  const doc = tab.state.doc;
  const contents = doc.sliceString(0, doc.length, tab.eol);
  const write = writes.then(() => writeFile(path, contents));
  // A failed write is its caller's to report; the next one still runs.
  writes = write.catch(() => {});
  await write;
  // The tab may have been renamed during the write.
  workspace.tabs.markSaved(tab.path, doc);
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
