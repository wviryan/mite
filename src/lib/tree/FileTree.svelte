<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import TreeNode from "./TreeNode.svelte";
  import type { Entry } from "./entry";
  import { treeView } from "./view.svelte";

  let { onopen }: { onopen: (path: string) => void } = $props();

  async function loadRoot(): Promise<Entry | null> {
    const path = await invoke<string | null>("get_root");
    return path === null ? null : { name: path.split("/").pop() || path, path, is_dir: true, ignored: false };
  }

  // Cmd+Shift+. like Finder's hidden-files toggle; moves into the keymap with item 5.
  function keydown(event: KeyboardEvent) {
    if (event.metaKey && event.shiftKey && event.code === "Period") {
      event.preventDefault();
      treeView.showIgnored = !treeView.showIgnored;
    }
  }
</script>

<svelte:window onkeydown={keydown} />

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
