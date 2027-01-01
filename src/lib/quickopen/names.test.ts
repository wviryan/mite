import { EditorState } from "@codemirror/state";
import { expect, test } from "vitest";
import { Workspace } from "../workspace/workspaces.svelte";
import { offered, pathOf } from "./names";

test("a tab outside the folder is offered by its whole path, which picking it opens", () => {
  const workspace = new Workspace("/work/mite");
  workspace.tabs.open("/etc/hosts", EditorState.create());

  const names = offered(workspace, ["/work/mite/src/main.ts"]);
  expect(names).toEqual(["/etc/hosts", "src/main.ts"]);
  expect(names.map((name) => pathOf(workspace, name))).toEqual(["/etc/hosts", "/work/mite/src/main.ts"]);
});
