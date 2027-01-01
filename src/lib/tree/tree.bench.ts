import { test, vi } from "vitest";
import { time } from "../bench";
import { Workspace } from "../workspace/workspaces.svelte";
import type { Entry } from "./entry";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

const entry = (path: string, is_dir = false): Entry => ({
  name: path.slice(path.lastIndexOf("/") + 1),
  path,
  is_dir,
  ignored: false,
});

test("tree expand", async (context) => {
  const { tree } = new Workspace("/a");
  tree.listings.set("/a", [entry("/a/src", true)]);
  tree.listings.set(
    "/a/src",
    Array.from({ length: 2800 }, (_, i) => entry(`/a/src/file${(i * 7919) % 2800}.ts`)),
  );

  await time(context, "tree expand 2800 rows", () => {
    tree.toggleOpen("/a/src");
    if (tree.visible().length !== 2802) throw new Error("the folder didn't open");
    tree.toggleOpen("/a/src");
  });
});
