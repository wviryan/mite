import { indentUnit } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { invoke } from "@tauri-apps/api/core";
import { flushSync } from "svelte";
import { expect, test, vi } from "vitest";
import { runCommand } from "../keys/commands";
import { screen, settings } from "../settings/settings.svelte";
import { Workspace, workspaces } from "../workspace/workspaces.svelte";
import { closeFocused, editorStatus, openFile, refreshBases, reloadChanged } from "./files.svelte";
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

test("while the settings show, closing hides them and keeps the tab; opening a file hides them too", async () => {
  const workspace = new Workspace("/a");
  workspace.tabs.open("/a/x", EditorState.create());

  screen.shown = true;
  await closeFocused(workspace);
  expect(screen.shown).toBe(false);
  expect(workspace.tabs.list).toHaveLength(1);

  screen.shown = true;
  await openFile(workspace, "/a/x");
  expect(screen.shown).toBe(false);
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

test("opens a deleted file at its committed text, read-only and never written, until the file is back", async () => {
  workspaces.open("/d");
  const workspace = workspaces.active!;
  workspace.changes = new Map([["/d/x", "deleted"]]);
  const commands: string[] = [];
  vi.mocked(invoke).mockImplementation(async (command) => {
    commands.push(command);
    return command === "base_text" ? "committed\n" : "restored\n";
  });

  await openFile(workspace, "/d/x");
  const tab = workspace.tabs.active!;
  expect(tab.deleted).toBe(true);
  expect(tab.state.doc.toString()).toBe("committed\n");
  expect(tab.state.readOnly).toBe(true);
  runCommand("file.save");
  await refreshBases(workspace);
  expect(commands).toEqual(["base_text"]);

  workspace.changes = new Map();
  await openFile(workspace, "/d/x");
  expect(workspace.tabs.active?.deleted).toBe(false);
  expect(workspace.tabs.active?.state.doc.toString()).toBe("restored\n");
});

test("an open tab takes tab width and indent from the settings and follows a change", async () => {
  workspaces.open("/s");
  const workspace = workspaces.active!;
  vi.mocked(invoke).mockImplementation(async (command) => (command === "base_text" ? null : "text\n"));
  const indent = () => {
    const { state } = workspace.tabs.active!;
    return [state.tabSize, state.facet(indentUnit)];
  };

  await openFile(workspace, "/s/x");
  expect(indent()).toEqual([2, "  "]);

  settings["editor.tabWidth"] = 4;
  flushSync();
  expect(indent()).toEqual([4, "    "]);
});

test("previewed files share one tab, and opening a previewed file without preview keeps it", async () => {
  const workspace = new Workspace("/a");
  vi.mocked(invoke).mockImplementation(async (command) => (command === "base_text" ? null : "text\n"));
  const paths = () => workspace.tabs.list.map((tab) => tab.path);

  await openFile(workspace, "/a/x", undefined, true);
  await openFile(workspace, "/a/y", undefined, true);
  expect(paths()).toEqual(["/a/y"]);

  await openFile(workspace, "/a/y");
  await openFile(workspace, "/a/x", undefined, true);
  expect(paths()).toEqual(["/a/y", "/a/x"]);
});

test("a file gone from disk closes its clean tab; an edited or merely unreadable one stays as unsaved", async () => {
  const workspace = new Workspace("/a");
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === "read_file") throw "cannot read";
    return (args as { path: string }).path === "/a/locked";
  });
  for (const path of ["/a/clean", "/a/edited", "/a/locked"]) workspace.tabs.open(path, EditorState.create());
  workspace.tabs.edit("/a/edited", "typed");

  reloadChanged(workspace, ["/a"]);

  await vi.waitFor(() => expect(workspace.tabs.list.at(-1)?.saved).toBeNull());
  expect(workspace.tabs.list.map((tab) => [tab.path, tab.saved])).toEqual([
    ["/a/edited", null],
    ["/a/locked", null],
  ]);
});

test("saving keeps the line ending most lines of the file have", async () => {
  workspaces.open("/e");
  const workspace = workspaces.active!;
  const files: Record<string, string> = { "/e/crlf": "a\r\nb\r\n", "/e/stray": "a\nb\r\nc\n" };
  const written: unknown[] = [];
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === "write_file") written.push((args as { contents: string }).contents);
    return command === "read_file" ? files[(args as { path: string }).path] : null;
  });

  for (const path of Object.keys(files)) {
    await openFile(workspace, path);
    runCommand("file.save");
  }

  await vi.waitFor(() => expect(written).toEqual(["a\r\nb\r\n", "a\nb\nc\n"]));
});

test("saving follows a line ending changed on disk", async () => {
  workspaces.open("/f");
  const workspace = workspaces.active!;
  let disk = "a\n";
  let written: unknown;
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === "write_file") written = (args as { contents: string }).contents;
    return command === "read_file" ? disk : null;
  });
  await openFile(workspace, "/f/x");

  disk = "a\r\n";
  reloadChanged(workspace, ["/f/x"]);
  await vi.waitFor(() => expect(vi.mocked(invoke)).toHaveBeenLastCalledWith("read_file", { path: "/f/x" }));
  runCommand("file.save");

  await vi.waitFor(() => expect(written).toBe("a\r\n"));
});

test("a successful background reload keeps the error of a failed save", async () => {
  const workspace = new Workspace("/a");
  workspace.tabs.open("/a/x", EditorState.create());
  vi.mocked(invoke).mockImplementation(async () => "changed\n");
  editorStatus.error = "cannot write";

  reloadChanged(workspace, ["/a/x"]);

  await vi.waitFor(() => expect(workspace.tabs.list[0].state.doc.toString()).toBe("changed\n"));
  expect(editorStatus.error).toBe("cannot write");
});

test("a batch of changes waits for the one before it", async () => {
  const workspace = new Workspace("/a");
  workspace.tabs.open("/a/x", EditorState.create());
  let finishFirst = (_text: string) => {};
  const reads = [new Promise<string>((resolve) => (finishFirst = resolve)), Promise.resolve("second\n")];
  vi.mocked(invoke).mockImplementation(() => reads.shift()!);

  reloadChanged(workspace, ["/a/x"]);
  reloadChanged(workspace, ["/a/x"]);
  await new Promise((resolve) => setTimeout(resolve));
  expect(reads).toHaveLength(1);

  finishFirst("first\n");
  await vi.waitFor(() => expect(workspace.tabs.list[0].state.doc.toString()).toBe("second\n"));
});
