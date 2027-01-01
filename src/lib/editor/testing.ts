import { EditorState } from "@codemirror/state";
import { invoke } from "@tauri-apps/api/core";
import { vi } from "vitest";
import { workspaces } from "../workspace/workspaces.svelte";
import { reloadChanged } from "./files.svelte";

/** Opens `/<name>/x` as "old" and fails its reread after a disk change; `disk.answer` answers the overwrite question. */
export async function failReread(name: string, typed?: string) {
  workspaces.open(`/${name}`);
  const workspace = workspaces.active!;
  const path = `/${name}/x`;
  workspace.tabs.open(path, EditorState.create({ doc: "old" }));
  if (typed) workspace.tabs.edit(path, typed);
  const disk = { readable: false, answer: false, written: [] as string[] };
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === "read_file" && !disk.readable) throw "cannot read";
    if (command === "write_file") disk.written.push((args as { contents: string }).contents);
    if (command === "ask_overwrite") return disk.answer;
    if (command === "ask_unsaved") return "save";
    return command === "read_file" ? "newer" : command === "check_path_exists";
  });
  reloadChanged(workspace, [path]);
  await new Promise((resolve) => setTimeout(resolve));
  return { workspace, path, disk };
}
