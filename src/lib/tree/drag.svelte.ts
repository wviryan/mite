import { folderStatus } from "../workspace/FolderPicker.svelte";
import type { Workspace } from "../workspace/workspaces.svelte";
import type { Entry } from "./entry";

/** How far, in px, a press on a row has to move before it becomes a drag, so clicks and double-clicks stay clicks. */
const threshold = 4;

type Drag = {
  workspace: Workspace;
  /** The dragged rows, in display order. */
  paths: string[];
  /** The pointer, in window coordinates. */
  x: number;
  y: number;
  /** The `data-drop` value under the pointer: the folder a drop moves into. */
  target: string | null;
};

/** The tree drag in progress, if any. */
export const drag = $state<{ current: Drag | null }>({ current: null });

/** The label that follows the pointer: the dragged row's name, or how many there are. */
export const dragLabel = ({ paths }: Drag) =>
  paths.length === 1 ? paths[0].slice(paths[0].lastIndexOf("/") + 1) : `${paths.length} items`;

/** The drop target under the point; a folder dragged onto its own row has none. */
function targetAt(x: number, y: number, paths: string[]): string | null {
  const target = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-drop]")?.dataset.drop ?? null;
  return target && !paths.includes(target) ? target : null;
}

/** Arms a drag of the selection, or of `row` alone if it isn't selected, from a press on `row`. Past the threshold
 *  the drag starts; releasing over a folder moves the rows there, anywhere else or Esc cancels. */
export function press(event: PointerEvent, workspace: Workspace, row: Entry) {
  if (event.button !== 0 || workspace.tree.renaming) return;
  const { clientX: startX, clientY: startY } = event;
  let started = false;

  function move(event: PointerEvent) {
    const { clientX: x, clientY: y } = event;
    if (!started) {
      if (Math.hypot(x - startX, y - startY) <= threshold) return;
      started = true;
      if (!workspace.tree.selected.has(row.path)) workspace.tree.select(row.path);
      const paths = workspace.tree.selectedRows().map((selected) => selected.path);
      drag.current = { workspace, paths, x, y, target: null };
    }
    if (!drag.current) return;
    drag.current.x = x;
    drag.current.y = y;
    drag.current.target = targetAt(x, y, drag.current.paths);
  }

  function key(event: KeyboardEvent) {
    if (event.key !== "Escape" || !drag.current) return;
    event.preventDefault();
    event.stopPropagation();
    drag.current = null;
  }

  function cancel() {
    drag.current = null;
    up();
  }

  function up() {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", cancel);
    window.removeEventListener("keydown", key, true);
    if (!started) return;
    // The click that follows this release, if the browser sends one, would open or rename the pressed row.
    const swallow = (event: MouseEvent) => event.stopPropagation();
    window.addEventListener("click", swallow, true);
    setTimeout(() => window.removeEventListener("click", swallow, true));
    const done = drag.current;
    drag.current = null;
    if (!done?.target) return;
    folderStatus.error = "";
    workspace.tree.moveInto(done.paths, done.target).catch((error) => (folderStatus.error = String(error)));
  }

  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", cancel);
  window.addEventListener("keydown", key, true);
}
