import { EditorState } from "@codemirror/state";
import { expect, test, vi } from "vitest";
import { Workspace } from "../workspace/workspaces.svelte";
import { closeFocused } from "./files.svelte";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn() }));

test("closes the shown terminal, and the file only while the editor shows", async () => {
  const workspace = new Workspace("/a");
  workspace.tabs.open("/a/x", EditorState.create());
  workspace.terminals.add();

  await closeFocused(workspace);
  expect(workspace.terminals.list).toEqual([]);
  expect(workspace.tabs.list).toHaveLength(1);

  await closeFocused(workspace);
  expect(workspace.tabs.list).toEqual([]);

  await closeFocused(workspace);
});
