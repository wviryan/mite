import { invoke } from "@tauri-apps/api/core";
import { beforeEach, expect, test, vi } from "vitest";
import { workspaces, workspaceStatus } from "../workspace/workspaces.svelte";
import { openFolder, openNew, picker } from "./folders.svelte";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

/** Answers each command with its entry; an Error entry rejects. */
function backend(replies: Record<string, unknown>) {
  vi.mocked(invoke).mockImplementation(async (command) => {
    const reply = replies[command];
    if (reply instanceof Error) throw reply.message;
    return reply;
  });
}

const roots = () => workspaces.list.map((workspace) => workspace.root);
const worktree = (path: string) => ({ path, branch: null });

beforeEach(() => {
  vi.mocked(invoke).mockReset();
  for (const root of roots()) workspaces.close(root);
  workspaces.open("/repo");
  picker.from = null;
  workspaceStatus.error = "";
});

test("a repository offers only the worktrees that aren't open yet", async () => {
  workspaces.open("/repo-open");
  workspaces.open("/repo");
  backend({ list_worktrees: ["/repo", "/repo-open", "/repo-closed"].map(worktree) });

  await openFolder();

  expect(picker.from).toBe("/repo");
  expect(picker.choices).toEqual([worktree("/repo-closed")]);
});

test("outside a repository the folder dialog opens the picked folder", async () => {
  backend({ list_worktrees: [], pick_folder: "/other" });

  await openFolder();

  expect(picker.from).toBeNull();
  expect(roots()).toEqual(["/repo", "/other"]);
});

test("a failed worktree listing shows in the status line, and the next success clears it", async () => {
  backend({ list_worktrees: new Error("git: not found") });

  await openFolder();
  expect(workspaceStatus.error).toBe("git: not found");

  backend({ list_worktrees: [], pick_folder: null });
  await openFolder();

  expect(workspaceStatus.error).toBe("");
  expect(roots()).toEqual(["/repo"]);
});

test("a new worktree is cut from the picker's folder and opened", async () => {
  backend({ list_worktrees: [worktree("/repo")], create_worktree: "/repo-feat" });
  await openFolder();

  await openNew("feat");

  expect(invoke).toHaveBeenCalledWith("create_worktree", { path: "/repo", branch: "feat" });
  expect(picker.from).toBeNull();
  expect(workspaces.activeRoot).toBe("/repo-feat");
});

test("a refused new worktree shows why and opens nothing", async () => {
  backend({ list_worktrees: [worktree("/repo")], create_worktree: new Error("branch old already exists") });
  await openFolder();

  await openNew("old");

  expect(workspaceStatus.error).toBe("branch old already exists");
  expect(roots()).toEqual(["/repo"]);
});
