import { invoke } from "@tauri-apps/api/core";
import { expect, test, vi } from "vitest";
import { editorStatus, openFile } from "../editor/files.svelte";
import { Workspaces } from "../workspace/workspaces.svelte";
import { restore, type Session, snapshot } from "./session.svelte";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn() }));

/** Every file reads as "one\ntwo\n" but the `unreadable` ones. */
function disk(...unreadable: string[]) {
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command !== "read_file") return null;
    if (unreadable.includes((args as { path: string }).path)) throw "unreadable";
    return "one\ntwo\n";
  });
}

const saved: Session = {
  active: "/a",
  folders: [
    {
      root: "/a",
      tabs: [
        { path: "/a/x", cursor: 5 },
        { path: "/a/y", cursor: 0 },
      ],
      activeTab: "/a/x",
      terminals: 2,
      shown: true,
    },
    { root: "/b", tabs: [{ path: "/b/z", cursor: 2 }], activeTab: "/b/z", terminals: 1, shown: false },
  ],
};

test("a restored session snapshots back to itself", async () => {
  disk();
  const workspaces = new Workspaces();

  await restore(workspaces, saved);

  expect(snapshot(workspaces)).toEqual(saved);
});

test("a snapshot leaves deleted-file tabs out", async () => {
  disk();
  const workspaces = new Workspaces();
  workspaces.open("/a");
  const workspace = workspaces.active!;
  await openFile(workspace, "/a/x");
  workspace.changes = new Map([["/a/gone", "deleted"]]);
  vi.mocked(invoke).mockResolvedValue("committed");
  await openFile(workspace, "/a/gone");

  expect(snapshot(workspaces).folders[0]).toMatchObject({ tabs: [{ path: "/a/x", cursor: 0 }], activeTab: null });
});

test("restore skips a file that can't be read and keeps a cursor inside its text", async () => {
  disk("/a/bad");
  const workspaces = new Workspaces();
  const tabs = [
    { path: "/a/x", cursor: 99 },
    { path: "/a/bad", cursor: 0 },
  ];

  await restore(workspaces, {
    active: "/a",
    folders: [{ root: "/a", tabs, activeTab: "/a/bad", terminals: 0, shown: false }],
  });

  expect(snapshot(workspaces).folders[0]).toMatchObject({ tabs: [{ path: "/a/x", cursor: 8 }], activeTab: "/a/x" });
  expect(editorStatus.error).toBe("");
});
