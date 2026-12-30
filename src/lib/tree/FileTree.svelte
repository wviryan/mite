<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { register } from "../keys/commands";
  import TreeNode from "./TreeNode.svelte";
  import type { Entry } from "./entry";
  import { treeView } from "./view.svelte";

  let { onopen }: { onopen: (path: string) => void } = $props();

  async function loadRoot(): Promise<Entry | null> {
    const path = await invoke<string | null>("get_root");
    return path === null ? null : { name: path.split("/").pop() || path, path, is_dir: true, ignored: false };
  }

  $effect(() => register("tree.toggleIgnored", () => (treeView.showIgnored = !treeView.showIgnored)));
</script>

<nav>
  {#await loadRoot() then root}
    {#if root}
      <ul>
        <TreeNode entry={root} {onopen} expanded />
      </ul>
    {:else}
      <p>No folder open</p>
    {/if}
  {:catch error}
    <p>{error}</p>
  {/await}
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

  p {
    padding: 0 8px;
  }
</style>
