import { EditorState } from "@codemirror/state";
import { invoke } from "@tauri-apps/api/core";
import { expect, test, vi } from "vitest";
import { failReread } from "../editor/testing";
import { runCommand } from "../keys/commands";
import { workspaces } from "../workspace/workspaces.svelte";
import "./lifecycle";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
const listeners = vi.hoisted(() => new Map<string, () => void>());
vi.mock("@tauri-apps/api/event", () => ({
  listen: (event: string, handler: () => void) => void listeners.set(event, handler),
}));

test("with several folders, the overwrite question on quit names the file's folder", async () => {
  for (const { root } of [...workspaces.list]) workspaces.close(root);
  await failReread("one", "typed");
  await failReread("two", "typed");

  listeners.get("quit-requested")!();

  await vi.waitFor(() => expect(vi.mocked(invoke)).toHaveBeenLastCalledWith("ask_overwrite", { name: "one/x" }));
});

test("quitting waits for a write that is still running", async () => {
  workspaces.open("/q");
  const workspace = workspaces.active!;
  workspace.tabs.open("/q/x", EditorState.create({ doc: "one" }));
  let finishWrite = () => {};
  const commands: string[] = [];
  vi.mocked(invoke).mockImplementation(async (command) => {
    commands.push(command);
    if (command === "write_file") await new Promise<void>((resolve) => (finishWrite = resolve));
    return command === "ask_unsaved" ? "discard" : null;
  });

  runCommand("file.save");
  listeners.get("quit-requested")!();
  await new Promise((resolve) => setTimeout(resolve));
  expect(commands).not.toContain("quit_app");

  finishWrite();
  await vi.waitFor(() => expect(commands).toContain("quit_app"));
});

test("cancelling the unsaved question keeps mite running, and the next quit asks again, once at a time", async () => {
  for (const { root } of [...workspaces.list]) workspaces.close(root);
  workspaces.open("/c");
  const workspace = workspaces.active!;
  workspace.tabs.open("/c/x", EditorState.create({ doc: "old" }));
  workspace.tabs.edit("/c/x", "typed");
  const commands: string[] = [];
  let answer = (_: string) => {};
  vi.mocked(invoke).mockImplementation((command) => {
    commands.push(command);
    return new Promise((resolve) => (answer = resolve));
  });

  listeners.get("quit-requested")!();
  listeners.get("quit-requested")!();
  await new Promise((resolve) => setTimeout(resolve));
  expect(commands).toEqual(["ask_unsaved"]);

  answer("cancel");
  await new Promise((resolve) => setTimeout(resolve));
  listeners.get("quit-requested")!();
  await new Promise((resolve) => setTimeout(resolve));
  expect(commands).toEqual(["ask_unsaved", "ask_unsaved"]);
  answer("cancel");
});
