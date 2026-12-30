<script module lang="ts">
  import { register } from "../keys/commands";
  import { folderStatus } from "../workspace/FolderPicker.svelte";
  import { type Workspace, workspaces } from "../workspace/workspaces.svelte";

  register("tree.toggleIgnored", () => {
    const workspace = workspaces.active;
    if (workspace) workspace.showIgnored = !workspace.showIgnored;
  });

  /** Rereads the folder's branch label, showing a git failure in the status line. */
  export function refreshBranch(workspace: Workspace) {
    workspace.refreshBranch().catch((error) => (folderStatus.error = `Branch of ${workspace.root}: ${error}`));
  }
</script>

<script lang="ts">
  import { Channel, invoke } from "@tauri-apps/api/core";
  import { untrack } from "svelte";
  import { openFile, reloadChanged } from "../editor/files.svelte";
  import BaseSelector from "../workspace/BaseSelector.svelte";
  import BranchLabel from "../workspace/BranchLabel.svelte";
  import TreeNode from "./TreeNode.svelte";
  import type { Entry } from "./entry";

  let { workspace }: { workspace: Workspace } = $props();

  // The offered bases follow HEAD and the parent branch; a base that moved makes the colors outdated.
  const head = $derived(workspace.branch?.head);
  const parent = $derived(workspace.branch?.parent);
  const baseRev = $derived(workspace.baseRev);
  $effect(() => {
    head;
    parent;
    untrack(() => workspace.refreshCommits()).catch(
      (error) => (folderStatus.error = `Commits of ${workspace.root}: ${error}`),
    );
  });
  $effect(() => {
    baseRev;
    workspace.changesStale = true;
  });

  // Git status runs only for the focused folder; a hidden one catches up when focused.
  $effect(() => {
    if (workspaces.activeRoot !== workspace.root || !workspace.changesStale) return;
    workspace.changesStale = false;
    workspace.refreshChanges().catch((error) => (folderStatus.error = `Changes of ${workspace.root}: ${error}`));
  });

  // Watches the folder while its tree is mounted, i.e. while the folder is open; changes refresh the tree,
  // open tabs, the branch label and the git colors.
  $effect(() => {
    const watched = workspace;
    refreshBranch(watched);
    const onChange = new Channel<string[]>();
    onChange.onmessage = (paths) => {
      watched.changed(paths);
      reloadChanged(watched, paths);
      refreshBranch(watched);
      watched.changesStale = true;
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
  {#if workspace.branch}
    <div class="branch"><BranchLabel info={workspace.branch} /></div>
    <div class="base"><BaseSelector {workspace} /></div>
  {/if}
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

  .branch {
    padding: 6px 8px 2px;
    color: #9d9d9d;
  }

  .base {
    padding: 2px 8px;
  }

  /* As wide as the longest row, so deeply nested names can be scrolled to. */
  ul {
    min-width: max-content;
    margin: 0;
    padding: 4px 0;
  }
</style>
