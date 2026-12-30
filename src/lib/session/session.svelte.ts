import { editorStatus, openFile } from "../editor/files.svelte";
import type { Workspaces } from "../workspace/workspaces.svelte";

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

/** Reopens the folders of `session` with their tabs, cursors and terminals; a file that can't be read is skipped. */
export async function restore(workspaces: Workspaces, session: Session) {
  for (const folder of session.folders) {
    workspaces.open(folder.root);
    const workspace = workspaces.active!;
    const { tabs, terminals } = workspace;
    for (const { path, cursor } of folder.tabs) {
      await openFile(workspace, path);
      tabs.moveCursor(path, cursor);
    }
    if (folder.activeTab) tabs.focus(folder.activeTab);
    for (let i = 0; i < folder.terminals; i++) terminals.add();
    terminals.shown = folder.shown;
  }
  if (session.active) workspaces.open(session.active);
  editorStatus.error = "";
}
