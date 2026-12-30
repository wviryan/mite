<script module lang="ts">
  import { register } from "../keys/commands";
  import { type Workspace, workspaces } from "../workspace/workspaces.svelte";

  register("tree.toggleIgnored", () => {
    const workspace = workspaces.active;
    if (workspace) workspace.showIgnored = !workspace.showIgnored;
  });
</script>

<script lang="ts">
  import { openFile } from "../editor/files.svelte";
  import TreeNode from "./TreeNode.svelte";
  import type { Entry } from "./entry";

  let { workspace }: { workspace: Workspace } = $props();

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
