import { EditorState } from "@codemirror/state";
import { expect, test } from "vitest";
import { Workspaces } from "./workspaces.svelte";

test("opening a folder twice keeps one workspace and focuses it", () => {
  const workspaces = new Workspaces();
  workspaces.open("/a");
  workspaces.open("/b");

  workspaces.open("/a");

  expect(workspaces.list.map((w) => w.root)).toEqual(["/a", "/b"]);
  expect(workspaces.active?.root).toBe("/a");
});

test("closing the active workspace focuses its right neighbour, else its left one", () => {
  const workspaces = new Workspaces();
  for (const root of ["/a", "/b", "/c"]) workspaces.open(root);
  workspaces.open("/b");

  workspaces.close("/b");
  expect(workspaces.active?.root).toBe("/c");

  workspaces.close("/c");
  expect(workspaces.active?.root).toBe("/a");
});

test("each workspace keeps its own editor tabs and terminals", () => {
  const workspaces = new Workspaces();
  workspaces.open("/a");
  workspaces.active!.tabs.open("/a/x", EditorState.create({ doc: "" }));
  workspaces.active!.terminals.add();

  workspaces.open("/b");

  expect(workspaces.active?.tabs.list).toHaveLength(0);
  expect(workspaces.active?.terminals.list).toHaveLength(0);
  workspaces.open("/a");
  expect(workspaces.active?.tabs.active?.path).toBe("/a/x");
  expect(workspaces.active?.terminals.list).toHaveLength(1);
});

test("closing the last workspace leaves none active", () => {
  const workspaces = new Workspaces();
  workspaces.open("/a");

  workspaces.close("/a");

  expect(workspaces.list).toHaveLength(0);
  expect(workspaces.active).toBeUndefined();
});
