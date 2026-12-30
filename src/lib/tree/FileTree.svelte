<script module lang="ts">
  import { register } from "../keys/commands";
  import { type Workspace, workspaces } from "../workspace/workspaces.svelte";

  register("tree.toggleIgnored", () => {
    const workspace = workspaces.active;
    if (workspace) workspace.showIgnored = !workspace.showIgnored;
  });
</script>

<script lang="ts">
  import { Channel, invoke } from "@tauri-apps/api/core";
  import { openFile, reloadChanged } from "../editor/files.svelte";
  import { folderStatus } from "../workspace/FolderPicker.svelte";
  import TreeNode from "./TreeNode.svelte";
  import type { Entry } from "./entry";

  let { workspace }: { workspace: Workspace } = $props();

  // Watches the folder while its tree is mounted, i.e. while the folder is open; changes refresh the tree and open tabs.
  $effect(() => {
    const watched = workspace;
    const onChange = new Channel<string[]>();
    onChange.onmessage = (paths) => {
      watched.changed(paths);
      reloadChanged(watched, paths);
    };
    let id: number | undefined;
    let closed = false;
    invoke<number>("watch", { path: watched.root, onChange })
      .then((started) => {
        id = started;
        if (closed) invoke("unwatch", { id });
      })
      .catch((error) => (folderStatus.error = `Watching ${watched.root}: ${error}`));
    return () => {
      closed = true;
      if (id !== undefined) invoke("unwatch", { id });
    };
  });

  const root: Entry = $derived({
    name: workspace.root.split("/").pop() || workspace.root,
    path: workspace.root,
    is_dir: true,
    ignored: false,
  });
</script>

<nav>
  <ul>
    <TreeNode entry={root} {workspace} onopen={(path) => openFile(workspace, path)} expanded />
  </ul>
</nav>

<style>
  nav {
    overflow: auto;
    font-size: 13px;
    user-select: none;
  }

  ul {
    margin: 0;
    padding: 4px 0;
  }
</style>
