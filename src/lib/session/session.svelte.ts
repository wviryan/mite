import { editorStatus, openFile } from "../editor/files.svelte";
import { type Workspaces, workspaces as openFolders } from "../workspace/workspaces.svelte";
import { loadSession, saveSession } from "./api";

/** What is open, as `session.rs` stores it; `cursor` is an offset in the editor's text. */
export type Session = {
  active: string | null;
  folders: {
    root: string;
    tabs: { path: string; cursor: number }[];
    activeTab: string | null;
    terminals: number;
    shown: boolean;
  }[];
};

/** The open folders as a session; deleted-file tabs are left out. */
export function snapshot(workspaces: Workspaces): Session {
  const folders = workspaces.list.map(({ root, tabs, terminals }) => {
    const files = tabs.list.filter((tab) => !tab.deleted);
    return {
      root,
      tabs: files.map((tab) => ({ path: tab.path, cursor: tab.state.selection.main.head })),
      activeTab: files.some((tab) => tab.path === tabs.activePath) ? tabs.activePath : null,
      terminals: terminals.list.length,
      shown: terminals.shown,
    };
  });
  return { active: workspaces.activeRoot, folders };
}

/** Reopens the folders of `session` with their tabs, cursors and terminals; a file that can't be read is skipped.
 *  A tab whose cursor is at the start keeps the view it opens in, so an SVG stays rendered. */
export async function restore(workspaces: Workspaces, session: Session) {
  for (const folder of session.folders) {
    workspaces.open(folder.root);
    const workspace = workspaces.active!;
    const { tabs, terminals } = workspace;
    for (const { path, cursor } of folder.tabs) {
      await openFile(workspace, path);
      if (cursor > 0) tabs.moveCursor(path, cursor);
    }
    if (folder.activeTab) tabs.focus(folder.activeTab);
    for (let i = 0; i < folder.terminals; i++) terminals.add();
    terminals.shown = folder.shown;
  }
  if (session.active) workspaces.open(session.active);
  editorStatus.error = "";
}

/** How long after the last change the session is saved. */
const SAVE_DELAY = 1000;
let saving = false;
let pending: ReturnType<typeof setTimeout> | undefined;

/** Restores the last session, then saves it after every change; rejects when the session can't be loaded, with
 *  saving still started. Nothing is saved before, so a half-restored session never replaces the stored one. */
export async function startSession() {
  try {
    const session = await loadSession();
    if (session) await restore(openFolders, session);
  } finally {
    saving = true;
    $effect.root(() => {
      $effect(() => {
        const session = snapshot(openFolders);
        clearTimeout(pending);
        pending = setTimeout(() => void save(session), SAVE_DELAY);
      });
    });
  }
}

/** Saves the session at once; does nothing while it is still being restored. */
export async function saveNow() {
  if (!saving) return;
  clearTimeout(pending);
  await save(snapshot(openFolders));
}

let saves = Promise.resolve();

// One save at a time: the backend may run two at once, and an older one must not land last.
function save(session: Session) {
  saves = saves.then(async () => {
    try {
      await saveSession(session);
    } catch (error) {
      editorStatus.error = String(error);
    }
  });
  return saves;
}
