import { baseName } from "../workspace/paths";
import { type Workspace, workspaces, workspaceStatus } from "../workspace/workspaces.svelte";
import type { Entry } from "./entry";
import { edgeStep } from "./scroll";

/** How far, in px, a press on a row has to move before it becomes a drag, so clicks and double-clicks stay clicks. */
const threshold = 4;

/** How long, in ms, a drag has to stay over a closed folder to open it. */
const hoverDelay = 700;

type Drag = {
  workspace: Workspace;
  /** The dragged rows, in display order. */
  paths: string[];
  /** The pointer, in window coordinates. */
  x: number;
  y: number;
  /** The `data-drop` value under the pointer: the folder a drop moves into, or "bar" for the folder bar. */
  target: string | null;
};

// Pointer events, not HTML5 drag and drop: Tauri's native drag-drop (used for Finder drops) can block it.

/** The tree drag in progress, if any. */
export const drag = $state<{ current: Drag | null }>({ current: null });

/** The label that follows the pointer: the dragged row's name, or how many there are. */
export const dragLabel = ({ paths }: Drag) => (paths.length === 1 ? baseName(paths[0]) : `${paths.length} items`);

/** The drop target under the point; a folder dragged onto its own row has none. */
function targetAt(x: number, y: number, paths: string[]): string | null {
  const target = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-drop]")?.dataset.drop ?? null;
  return target && !paths.includes(target) ? target : null;
}

/** Opens the dragged folders as folder tabs if dropped on the folder bar, else moves the rows into the folder. */
function drop({ workspace, paths, target }: Drag) {
  if (!target) return;
  workspaceStatus.error = "";
  if (target === "bar") {
    for (const row of workspace.tree.visible()) {
      if (row.is_dir && !row.deleted && paths.includes(row.path)) workspaces.open(row.path);
    }
    return;
  }
  workspace.tree.moveInto(paths, target).catch((error) => (workspaceStatus.error = String(error)));
}

/** Arms a drag of the selection, or of `row` alone if it isn't selected, from a press on `row`. Past the threshold
 *  the drag starts; releasing over a folder moves the rows there, over the folder
 *  bar opens the dragged folders, anywhere else or Esc cancels. Meanwhile a closed
 *  folder held under the pointer opens, and the tree scrolls while the pointer is near its top or bottom. */
export function press(event: PointerEvent, workspace: Workspace, row: Entry) {
  if (event.button !== 0 || workspace.tree.renaming) return;
  const { clientX: startX, clientY: startY } = event;
  const nav = (event.target as Element).closest("nav")!;
  let started = false;
  let hover: ReturnType<typeof setTimeout> | undefined;

  /** Finds the target under the pointer again; a new closed one starts the wait to open it. */
  function retarget(current: Drag) {
    const target = targetAt(current.x, current.y, current.paths);
    if (target === current.target) return;
    current.target = target;
    clearTimeout(hover);
    if (target && target !== "bar" && !workspace.tree.open.has(target)) {
      hover = setTimeout(() => workspace.tree.open.add(target), hoverDelay);
    }
  }

  // Runs every frame until the drag ends, as a pointer held still at an edge sends no events.
  function scroll() {
    if (!drag.current) return;
    const { left, right, top, bottom } = nav.getBoundingClientRect();
    const { x, y } = drag.current;
    const step = x >= left && x <= right ? edgeStep(y, top, bottom) : 0;
    if (step) {
      nav.scrollTop += step;
      retarget(drag.current);
    }
    requestAnimationFrame(scroll);
  }

  function move(event: PointerEvent) {
    const { clientX: x, clientY: y } = event;
    if (!started) {
      if (Math.hypot(x - startX, y - startY) <= threshold) return;
      started = true;
      if (!workspace.tree.selected.has(row.path)) workspace.tree.select(row.path);
      const paths = workspace.tree.selectedRows().map((selected) => selected.path);
      drag.current = { workspace, paths, x, y, target: null };
      requestAnimationFrame(scroll);
    }
    if (!drag.current) return;
    drag.current.x = x;
    drag.current.y = y;
    retarget(drag.current);
  }

  function key(event: KeyboardEvent) {
    if (event.key !== "Escape" || !drag.current) return;
    event.preventDefault();
    event.stopPropagation();
    clearTimeout(hover);
    drag.current = null;
  }

  function cancel() {
    drag.current = null;
    up();
  }

  function up() {
    clearTimeout(hover);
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
    if (done) drop(done);
  }

  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", cancel);
  window.addEventListener("keydown", key, true);
}
