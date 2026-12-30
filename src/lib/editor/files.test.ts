import { EditorState } from "@codemirror/state";
import { invoke } from "@tauri-apps/api/core";
import { expect, test, vi } from "vitest";
import { Workspace } from "../workspace/workspaces.svelte";
import { closeFocused, openFile, refreshBases } from "./files.svelte";
import { markedLines } from "./gutter";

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

test("marks an opened file against its committed text, and again after that text changes", async () => {
  const workspace = new Workspace("/a");
  let committed = "one\n";
  vi.mocked(invoke).mockImplementation(async (command) => (command === "base_text" ? committed : "one\ntwo\n"));
  const marks = () => markedLines(workspace.tabs.active!.state);

  await openFile(workspace, "/a/x");
  await vi.waitFor(() => expect(marks()).toEqual([[2, "added"]]));

  committed = "one\ntwo\n";
  await refreshBases(workspace);
  expect(marks()).toEqual([]);
});
