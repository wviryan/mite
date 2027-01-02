import { indentUnit, language } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { invoke } from "@tauri-apps/api/core";
import { flushSync } from "svelte";
import { beforeEach, expect, test, vi } from "vitest";
import { runCommand } from "../keys/commands";
import { screen, settings } from "../settings/settings.svelte";
import { Workspace, workspaces } from "../workspace/workspaces.svelte";
import { closeFocused, closeTab, editorStatus, openFile, refreshBases, reloadChanged } from "./files.svelte";
import { markedLines } from "./gutter";
import { failReread } from "./testing";
import { isDirty } from "./tabs.svelte";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

beforeEach(() => {
  vi.mocked(invoke).mockReset();
  settings["editor.tabWidth"] = 2;
});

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
  vi.mocked(invoke).mockImplementation(async (command) => {
    if (command === "check_is_binary") return false;
    return command === "read_base_text" ? committed : "one\ntwo\n";
  });
  const marks = () => markedLines(workspace.tabs.active!.state);

  await openFile(workspace, "/a/x");
  await vi.waitFor(() => expect(marks()).toEqual([[2, "added"]]));

  committed = "one\ntwo\n";
  await refreshBases(workspace);
  expect(marks()).toEqual([]);
});

test("with a commit's changes alone, marks the lines the commit wrote; none in a shallow clone's first commit", async () => {
  const workspace = new Workspace("/c");
  settings["git.commitDiff"] = "commit";
  let blamed = "";
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === "check_is_binary") return false;
    if (command !== "list_commit_lines") return command === "read_base_text" ? "one\n" : "one\ntwo\nthree\n";
    blamed = (args as { contents: string }).contents;
    return [2];
  });
  const marks = () => markedLines(workspace.tabs.active!.state);

  workspace.git.base = { kind: "commit", hash: "picked", parent: "before" };
  await openFile(workspace, "/c/x");
  await vi.waitFor(() => expect(marks()).toEqual([[2, "changed"]]));
  workspace.tabs.edit("/c/x", "typed\n");
  await refreshBases(workspace);
  expect(blamed).toBe("typed\n");

  workspace.git.base = { kind: "commit", hash: "picked", parent: "picked" };
  await refreshBases(workspace);
  expect(marks()).toEqual([]);
  settings["git.commitDiff"] = "since";
});

test("a file over 10 MB opens only after the question is accepted", async () => {
  const workspace = new Workspace("/a");
  let accept = false;
  vi.mocked(invoke).mockImplementation(async (command) => {
    if (command === "read_file_size") return 10 * 1024 * 1024 + 1;
    if (command === "ask_large") return accept;
    if (command === "check_is_binary") return false;
    return command === "read_base_text" ? null : "big\n";
  });

  await openFile(workspace, "/a/log");
  expect(workspace.tabs.list).toEqual([]);
  expect(editorStatus.error).toBe("");

  accept = true;
  await openFile(workspace, "/a/log");
  expect(workspace.tabs.active?.state.doc.toString()).toBe("big\n");
});

test("opens a deleted file at its committed text, read-only and never written, until the file is back", async () => {
  workspaces.open("/d");
  const workspace = workspaces.active!;
  workspace.git.changes = new Map([["/d/x", "deleted"]]);
  const commands: string[] = [];
  let onDisk = false;
  vi.mocked(invoke).mockImplementation(async (command) => {
    commands.push(command);
    if (command === "check_path_exists") return onDisk;
    if (command === "check_is_binary" || command === "check_base_is_binary") return false;
    return command === "read_base_text" ? "committed\n" : "restored\n";
  });

  await openFile(workspace, "/d/x");
  const tab = workspace.tabs.active!;
  expect(tab.deleted).toBe(true);
  expect(tab.state.doc.toString()).toBe("committed\n");
  expect(tab.state.readOnly).toBe(true);
  runCommand("file.save");
  await refreshBases(workspace);
  expect(commands).toEqual(["check_path_exists", "check_base_is_binary", "read_base_text"]);

  onDisk = true;
  await openFile(workspace, "/d/x");
  expect(workspace.tabs.active?.deleted).toBe(false);
  expect(workspace.tabs.active?.state.doc.toString()).toBe("restored\n");
});

test("a deleted image or other binary file opens as a deleted placeholder, its committed bytes never read as text", async () => {
  const workspace = new Workspace("/d");
  workspace.git.changes = new Map([
    ["/d/logo.png", "deleted"],
    ["/d/app.bin", "deleted"],
  ]);
  const commands: string[] = [];
  vi.mocked(invoke).mockImplementation(async (command) => {
    commands.push(command);
    return command === "check_base_is_binary";
  });

  await openFile(workspace, "/d/logo.png");
  await openFile(workspace, "/d/app.bin");

  const shown = workspace.tabs.list.map((tab) => [tab.path, tab.media, tab.deleted]);
  expect(shown).toEqual([
    ["/d/logo.png", "binary", true],
    ["/d/app.bin", "binary", true],
  ]);
  expect(commands).toEqual(["check_path_exists", "check_path_exists", "check_base_is_binary"]);
});

test("opens a file gone from disk at the picked commit's text, or its parent's when the commit deleted it", async () => {
  const workspace = new Workspace("/e");
  settings["git.commitDiff"] = "commit";
  workspace.git.base = { kind: "commit", hash: "picked", parent: "before" };
  workspace.git.changes = new Map([
    ["/e/added", "added"],
    ["/e/removed", "deleted"],
  ]);
  vi.mocked(invoke).mockImplementation(async (command, args) =>
    command === "check_path_exists" || command === "check_base_is_binary" ? false : (args as { base: string }).base,
  );

  for (const [path, rev] of [
    ["/e/added", "picked"],
    ["/e/removed", "before"],
  ]) {
    await openFile(workspace, path);
    expect(workspace.tabs.active?.deleted).toBe(true);
    expect(workspace.tabs.active?.state.doc.toString()).toBe(rev);
  }
  settings["git.commitDiff"] = "since";
});

test("an open tab takes tab width and indent from the settings and follows a change", async () => {
  workspaces.open("/s");
  const workspace = workspaces.active!;
  vi.mocked(invoke).mockImplementation(async (command) => {
    if (command === "check_is_binary") return false;
    return command === "read_base_text" ? null : "text\n";
  });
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
  vi.mocked(invoke).mockImplementation(async (command) => (command === "read_base_text" ? null : "text\n"));
  const paths = () => workspace.tabs.list.map((tab) => tab.path);

  await openFile(workspace, "/a/x", undefined, true);
  await openFile(workspace, "/a/y", undefined, true);
  expect(paths()).toEqual(["/a/y"]);

  await openFile(workspace, "/a/y");
  await openFile(workspace, "/a/x", undefined, true);
  expect(paths()).toEqual(["/a/y", "/a/x"]);
});

test("a file gone from disk closes its clean tab; an edited one stays as unsaved, an unreadable one clean", async () => {
  const workspace = new Workspace("/a");
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === "read_file") throw `${(args as { path: string }).path}: cannot read`;
    return (args as { path: string }).path === "/a/locked";
  });
  for (const path of ["/a/clean", "/a/edited", "/a/locked"]) workspace.tabs.open(path, EditorState.create());
  workspace.tabs.edit("/a/edited", "typed");
  editorStatus.error = "";

  reloadChanged(workspace, ["/a"]);

  await vi.waitFor(() => expect(editorStatus.error).toBe("/a/locked: cannot read"));
  expect(workspace.tabs.list.map((tab) => [tab.path, isDirty(tab)])).toEqual([
    ["/a/edited", true],
    ["/a/locked", false],
  ]);
});

test("a failed reread of a clean file shows its error and still rereads the other tabs", async () => {
  const workspace = new Workspace("/a");
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === "check_path_exists") return true;
    const { path } = args as { path: string };
    if (path === "/a/y") return "changed\n";
    throw `${path}: cannot read`;
  });
  for (const path of ["/a/x", "/a/y", "/a/z"]) workspace.tabs.open(path, EditorState.create());
  editorStatus.error = "";

  reloadChanged(workspace, ["/a"]);

  await vi.waitFor(() => expect(editorStatus.error).toBe("/a/x: cannot read"));
  expect(workspace.tabs.list.map(isDirty)).toEqual([false, false, false]);
  expect(workspace.tabs.list[1].state.doc.toString()).toBe("changed\n");
});

test.each([
  ["a clean", undefined],
  ["an edited", "typed"],
])("saving %s file whose reread failed writes only after Overwrite", async (name, typed) => {
  const { disk } = await failReread(name, typed);

  runCommand("file.save");
  await new Promise((resolve) => setTimeout(resolve));
  expect(vi.mocked(invoke)).toHaveBeenLastCalledWith("ask_overwrite", { name: "x" });
  expect(disk.written).toEqual([]);

  disk.answer = true;
  runCommand("file.save");
  await vi.waitFor(() => expect(disk.written).toEqual([typed ?? "old"]));
});

test("a later successful reread lets a save write without asking", async () => {
  const { workspace, path, disk } = await failReread("reread");

  disk.readable = true;
  reloadChanged(workspace, [path]);
  await vi.waitFor(() => expect(workspace.tabs.active!.state.doc.toString()).toBe("newer"));
  runCommand("file.save");

  await vi.waitFor(() => expect(disk.written).toEqual(["newer"]));
});

test("cancelling the overwrite while saving on close keeps the tab and its edits", async () => {
  const { workspace, path, disk } = await failReread("closing", "typed");

  await closeTab(workspace, path);

  expect(disk.written).toEqual([]);
  expect(workspace.tabs.list.map(isDirty)).toEqual([true]);
});

test("cancelling the overwrite keeps the shown reread error", async () => {
  const { workspace } = await failReread("kept");
  editorStatus.error = "x: cannot read";

  runCommand("file.save");
  await new Promise((resolve) => setTimeout(resolve));

  expect(workspace.tabs.active!.stale).toBe(true);
  expect(editorStatus.error).toBe("x: cannot read");
});

test("a save while a failed reread is still being handled asks first", async () => {
  workspaces.open("/early");
  const workspace = workspaces.active!;
  workspace.tabs.open("/early/x", EditorState.create({ doc: "old" }));
  const commands: string[] = [];
  let answerExists = (_: boolean) => {};
  vi.mocked(invoke).mockImplementation((command) => {
    commands.push(command);
    if (command === "read_file") return Promise.reject("cannot read");
    if (command === "check_path_exists") return new Promise<boolean>((resolve) => (answerExists = resolve));
    return Promise.resolve(false);
  });

  reloadChanged(workspace, ["/early/x"]);
  await new Promise((resolve) => setTimeout(resolve));
  runCommand("file.save");
  await new Promise((resolve) => setTimeout(resolve));

  expect(commands).toContain("ask_overwrite");
  expect(commands).not.toContain("write_file");
  // Lets the batch finish, as later reloads queue behind it.
  answerExists(true);
});

// Rust commands run off the main thread, so their replies can overtake each other.

test("a save waits for the one before it, so two writes never mix in the file", async () => {
  workspaces.open("/w");
  const workspace = workspaces.active!;
  workspace.tabs.open("/w/x", EditorState.create({ doc: "one" }));
  const written: string[] = [];
  const finish: (() => void)[] = [];
  vi.mocked(invoke).mockImplementation((command, args) => {
    if (command !== "write_file") return Promise.resolve(null);
    written.push((args as { contents: string }).contents);
    return new Promise<void>((resolve) => finish.push(resolve));
  });

  runCommand("file.save");
  workspace.tabs.edit("/w/x", "two");
  runCommand("file.save");
  await new Promise((resolve) => setTimeout(resolve));
  expect(written).toEqual(["one"]);

  finish[0]();
  await vi.waitFor(() => expect(written).toEqual(["one", "two"]));
  finish[1]();
  await vi.waitFor(() => expect(workspace.tabs.active!.saved?.toString()).toBe("two"));
});

test.each(["starts before", "starts during"])(
  "a reload never takes text from a save that %s its read",
  async (order) => {
    workspaces.open(`/r ${order}`);
    const workspace = workspaces.active!;
    const path = `${workspace.root}/x`;
    workspace.tabs.open(path, EditorState.create({ doc: "old" }));
    workspace.tabs.markSaved(path, workspace.tabs.active!.state.doc);
    workspace.tabs.edit(path, "new");
    let disk = "old";
    let finishWrite = () => {};
    const commands: string[] = [];
    const save = () => runCommand("file.save");
    vi.mocked(invoke).mockImplementation(async (command) => {
      commands.push(command);
      if (command === "write_file") {
        // A write truncates the file before it fills it again.
        disk = "";
        await new Promise<void>((resolve) => (finishWrite = resolve));
        disk = "new";
      }
      if (command === "read_file") {
        if (order === "starts during" && !commands.includes("write_file")) save();
        await Promise.resolve();
        return disk;
      }
    });

    if (order === "starts before") save();
    reloadChanged(workspace, [path]);
    await new Promise((resolve) => setTimeout(resolve));
    finishWrite();
    await new Promise((resolve) => setTimeout(resolve));

    expect(commands).not.toContain("ask_reload");
    expect(workspace.tabs.active!.saved?.toString()).toBe("new");
  },
);

test("gutter marks ignore a committed text that arrives after a newer one", async () => {
  const workspace = new Workspace("/g");
  let late = (_: string) => {};
  let calls = 0;
  vi.mocked(invoke).mockImplementation((command) => {
    if (command === "check_is_binary") return Promise.resolve(false);
    if (command !== "read_base_text") return Promise.resolve("one\ntwo\n");
    return ++calls === 1 ? new Promise<string>((resolve) => (late = resolve)) : Promise.resolve("one\ntwo\n");
  });

  await openFile(workspace, "/g/x");
  await refreshBases(workspace);
  late("one\n");
  await new Promise((resolve) => setTimeout(resolve));

  expect(markedLines(workspace.tabs.active!.state)).toEqual([]);
});

test("a preview that loads after a later click was opened is dropped", async () => {
  const workspace = new Workspace("/p");
  let finishSlow = (_: string) => {};
  const slowText = new Promise<string>((resolve) => (finishSlow = resolve));
  vi.mocked(invoke).mockImplementation((command, args) => {
    if (command !== "read_file") return Promise.resolve(null);
    return (args as { path: string }).path === "/p/slow" ? slowText : Promise.resolve("text\n");
  });

  const slow = openFile(workspace, "/p/slow", undefined, true);
  await openFile(workspace, "/p/fast", undefined, true);
  finishSlow("text\n");
  await slow;

  expect(workspace.tabs.list.map((tab) => tab.path)).toEqual(["/p/fast"]);
});

test.each(["another open", "a tab pick"])("a file that loads after %s doesn't take the focus back", async (later) => {
  const workspace = new Workspace("/k");
  workspace.tabs.open("/k/first", EditorState.create());
  workspace.tabs.open("/k/shown", EditorState.create());
  let finishSlow = (_: string) => {};
  const slowText = new Promise<string>((resolve) => (finishSlow = resolve));
  vi.mocked(invoke).mockImplementation((command, args) => {
    if (command !== "read_file") return Promise.resolve(null);
    return (args as { path: string }).path === "/k/slow" ? slowText : Promise.resolve("text\n");
  });

  const slow = openFile(workspace, "/k/slow");
  if (later === "a tab pick") workspace.tabs.focus("/k/first");
  else await openFile(workspace, "/k/first");
  finishSlow("text\n");
  await slow;

  expect(workspace.tabs.list.map((tab) => tab.path)).toContain("/k/slow");
  expect(workspace.tabs.activePath).toBe("/k/first");
});

test("a reload rereads a file whose read failed while it was being saved", async () => {
  workspaces.open("/u");
  const workspace = workspaces.active!;
  workspace.tabs.open("/u/x", EditorState.create({ doc: "new" }));
  workspace.tabs.markSaved("/u/x", workspace.tabs.active!.state.doc);
  let finishWrite = () => {};
  let written = false;
  let rereads = 0;
  vi.mocked(invoke).mockImplementation(async (command) => {
    if (command === "write_file") {
      await new Promise<void>((resolve) => (finishWrite = resolve));
      written = true;
    }
    if (command === "read_file") {
      if (written) {
        rereads++;
        return "new";
      }
      // The save starts under this read, which then finds the file cut off inside a character.
      runCommand("file.save");
      await Promise.resolve();
      throw "stream did not contain valid UTF-8";
    }
    return command === "check_path_exists" ? true : null;
  });

  reloadChanged(workspace, ["/u/x"]);
  await new Promise((resolve) => setTimeout(resolve));
  // Not marked as gone while the write is still running.
  expect(workspace.tabs.active!.saved?.toString()).toBe("new");
  finishWrite();
  await vi.waitFor(() => expect(rereads).toBe(1));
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

test.each([
  ["yes takes the disk text", true, "newer", false],
  ["no keeps the edits", false, "typed", true],
])("a file changed on disk under unsaved edits asks to reload: %s", async (_, reload, text, dirty) => {
  const workspace = new Workspace("/a");
  workspace.tabs.open("/a/x", EditorState.create({ doc: "old" }));
  workspace.tabs.edit("/a/x", "typed");
  let asked = 0;
  vi.mocked(invoke).mockImplementation(async (command) => {
    if (command !== "ask_reload") return "newer";
    asked++;
    return reload;
  });

  reloadChanged(workspace, ["/a/x"]);
  await new Promise((resolve) => setTimeout(resolve));

  const tab = () => workspace.tabs.active!;
  expect([asked, tab().state.doc.toString(), isDirty(tab())]).toEqual([1, text, dirty]);

  // The same disk text has been answered for.
  reloadChanged(workspace, ["/a/x"]);
  await new Promise((resolve) => setTimeout(resolve));
  expect(asked).toBe(1);
});

test("a failed write shows its error and leaves the tab unsaved, and a later save still writes", async () => {
  workspaces.open("/full");
  const workspace = workspaces.active!;
  workspace.tabs.open("/full/x", EditorState.create({ doc: "old" }));
  workspace.tabs.edit("/full/x", "typed");
  let full = true;
  const written: unknown[] = [];
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command !== "write_file") return null;
    if (full) throw "disk full";
    written.push((args as { contents: string }).contents);
  });
  editorStatus.error = "";

  runCommand("file.save");
  await vi.waitFor(() => expect(editorStatus.error).toBe("disk full"));
  expect(isDirty(workspace.tabs.active!)).toBe(true);

  full = false;
  runCommand("file.save");
  await vi.waitFor(() => expect(written).toEqual(["typed"]));
  await vi.waitFor(() => expect(isDirty(workspace.tabs.active!)).toBe(false));
  expect(editorStatus.error).toBe("");
});

test("a file renamed while it is being saved ends up saved under its new name", async () => {
  workspaces.open("/r");
  const workspace = workspaces.active!;
  workspace.tabs.open("/r/x", EditorState.create({ doc: "old" }));
  workspace.tabs.edit("/r/x", "typed");
  let finish: (() => void) | undefined;
  vi.mocked(invoke).mockImplementation((command) => {
    if (command !== "write_file") return Promise.resolve(null);
    return new Promise<void>((resolve) => (finish = resolve));
  });

  runCommand("file.save");
  await vi.waitFor(() => expect(finish).toBeDefined());
  workspace.renamed("/r/x", "/r/y");
  finish!();

  await vi.waitFor(() => expect(isDirty(workspace.tabs.active!)).toBe(false));
  expect(workspace.tabs.active!.path).toBe("/r/y");
});

// Nothing watches a file outside the folder, so the save itself looks at the disk.
test("saving a file outside the folder asks first only when it changed on disk", async () => {
  workspaces.open("/o");
  const workspace = workspaces.active!;
  workspace.tabs.open("/elsewhere/x", EditorState.create({ doc: "old" }));
  workspace.tabs.edit("/elsewhere/x", "typed");
  let disk = "newer";
  let overwrite = false;
  const asked: unknown[] = [];
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === "read_file") return disk;
    if (command === "write_file") disk = (args as { contents: string }).contents;
    if (command !== "ask_overwrite") return null;
    asked.push(args);
    return overwrite;
  });
  const save = async () => {
    runCommand("file.save");
    await new Promise((resolve) => setTimeout(resolve));
  };

  await save();
  expect([asked, disk]).toEqual([[{ name: "/elsewhere/x" }], "newer"]);

  overwrite = true;
  await save();
  expect(disk).toBe("typed");

  workspace.tabs.edit("/elsewhere/x", "more");
  await save();
  expect([asked.length, disk]).toEqual([2, "more"]);
});

test("a script without an extension is highlighted by its #! line", async () => {
  const workspace = new Workspace("/a");
  vi.mocked(invoke).mockImplementation(async (command) => (command === "read_file" ? "#!/bin/sh\necho\n" : null));

  await openFile(workspace, "/a/gradlew");
  expect(workspace.tabs.active!.state.facet(language)?.name).toBe("shell");
});

test("an image opens as a media tab: no size question, no text read, no committed text, never written", async () => {
  workspaces.open("/m");
  const workspace = workspaces.active!;
  const commands: string[] = [];
  vi.mocked(invoke).mockImplementation(async (command) => {
    commands.push(command);
    if (command === "read_file_size") return 10 * 1024 * 1024 + 1;
    return command === "check_path_exists";
  });

  await openFile(workspace, "/m/big.png");
  runCommand("file.save");
  await refreshBases(workspace);

  const tab = workspace.tabs.active!;
  expect([tab.path, tab.media, tab.state.readOnly, isDirty(tab)]).toEqual(["/m/big.png", "image", true, false]);
  expect(commands).toEqual(["check_path_exists", "read_file_stamp"]);
});

test("a media tab's version goes up only when its file changes on disk, and deleting the file closes the tab", async () => {
  const workspace = new Workspace("/a");
  let onDisk = true;
  let stamp = "1";
  let stamped = 0;
  vi.mocked(invoke).mockImplementation(async (command) => {
    if (command === "read_file_stamp") return (stamped++, stamp);
    return command === "check_path_exists" ? onDisk : null;
  });
  await openFile(workspace, "/a/x.mp4");

  // Another file written into the folder leaves a playing video alone.
  reloadChanged(workspace, ["/a"]);
  await vi.waitFor(() => expect(stamped).toBe(2));
  expect(workspace.tabs.active?.version).toBeUndefined();

  stamp = "2";
  reloadChanged(workspace, ["/a/x.mp4"]);
  await vi.waitFor(() => expect(workspace.tabs.active?.version).toBe(1));

  onDisk = false;
  reloadChanged(workspace, ["/a"]);
  await vi.waitFor(() => expect(workspace.tabs.list).toEqual([]));
});

test("an image that is gone from disk opens no tab and shows the error", async () => {
  const workspace = new Workspace("/a");
  vi.mocked(invoke).mockImplementation(async (command) => {
    if (command === "read_file") throw "cannot read";
    return command === "read_file_size" ? 0 : false;
  });

  await openFile(workspace, "/a/gone.png");

  expect(workspace.tabs.list).toEqual([]);
  expect(editorStatus.error).toBe("cannot read");
});

test("a binary file opens as a placeholder tab: no size question, no text read", async () => {
  const workspace = new Workspace("/b");
  const commands: string[] = [];
  vi.mocked(invoke).mockImplementation(async (command) => {
    commands.push(command);
    return command === "check_is_binary";
  });

  await openFile(workspace, "/b/app.zip");

  const tab = workspace.tabs.active!;
  expect([tab.path, tab.media]).toEqual(["/b/app.zip", "binary"]);
  expect(commands).toEqual(["check_is_binary", "read_file_stamp"]);
});
