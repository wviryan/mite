import { invoke } from "@tauri-apps/api/core";
import { beforeEach, expect, test, vi } from "vitest";
import { Workspace, workspaces, workspaceStatus } from "../workspace/workspaces.svelte";
import { press } from "./drag.svelte";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn() }));

// Tests run without a DOM: the window only passes events on, and the document only says what is under the pointer.
let under = "";
beforeEach(() => {
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("document", { elementFromPoint: () => ({ closest: () => ({ dataset: { drop: under } }) }) });
  vi.stubGlobal("requestAnimationFrame", () => 0);
});

function workspace() {
  const workspace = new Workspace("/a");
  workspace.tree.listings.set("/a", [
    { name: "b.ts", path: "/a/b.ts", is_dir: false, ignored: false },
    { name: "out", path: "/a/out", is_dir: true, ignored: false },
    { name: "src", path: "/a/src", is_dir: true, ignored: false },
  ]);
  workspace.git.changes = new Map([["/a/gone/x", "deleted"]]);
  return workspace;
}

/** Drags the selected rows from the first of them and releases over the `data-drop` value `target`. */
function dragTo(workspace: Workspace, target: string) {
  under = target;
  const row = workspace.tree.selectedRows()[0];
  press(
    { button: 0, clientX: 0, clientY: 0, target: { closest: () => null } } as unknown as PointerEvent,
    workspace,
    row,
  );
  window.dispatchEvent(Object.assign(new Event("pointermove"), { clientX: 50, clientY: 50 }));
  window.dispatchEvent(new Event("pointerup"));
}

test("a drop on the folder bar opens only the dragged folders that still exist", () => {
  const w = workspace();
  for (const path of ["/a/b.ts", "/a/gone", "/a/src"]) w.tree.toggle(path);
  expect(w.tree.selectedRows()).toHaveLength(3);

  dragTo(w, "bar");

  expect(workspaces.list.map((opened) => opened.root)).toEqual(["/a/src"]);
});

test("a drop on a folder moves the rows into it and shows why it couldn't", async () => {
  const w = workspace();
  w.tree.select("/a/b.ts");
  vi.mocked(invoke).mockRejectedValue("already there");

  dragTo(w, "/a/out");

  await vi.waitFor(() => expect(workspaceStatus.error).toBe("already there"));
  expect(invoke).toHaveBeenCalledWith("rename_path", { from: "/a/b.ts", to: "/a/out/b.ts" });
});
