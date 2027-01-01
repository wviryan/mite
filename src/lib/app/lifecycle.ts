import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { confirmClose, writesDone } from "../editor/files.svelte";
import { saveNow } from "../session/session.svelte";
import { unsavedIn, type Workspace, workspaces } from "../workspace/workspaces.svelte";

void listen("quit-requested", () => void quit());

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
    await writesDone();
    await invoke("quit");
  } finally {
    quitting = false;
  }
}
