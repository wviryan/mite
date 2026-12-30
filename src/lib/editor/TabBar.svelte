<script lang="ts">
  import type { Workspace } from "../workspace/workspaces.svelte";
  import { closeTab } from "./files.svelte";
  import { isDirty } from "./tabs.svelte";

  let { workspace }: { workspace: Workspace } = $props();
</script>

<div class="bar">
  {#each workspace.tabs.list as tab (tab.path)}
    <div class={["tab", { active: tab.path === workspace.tabs.activePath }]} title={tab.path}>
      <button class={["name", { deleted: tab.deleted }]} onclick={() => workspace.tabs.focus(tab.path)}>
        {tab.path.split("/").pop()}{tab.deleted ? " (deleted)" : ""}
      </button>
      <button class="close" aria-label="Close" onclick={() => closeTab(workspace, tab.path)}>
        {isDirty(tab) ? "●" : "×"}
      </button>
    </div>
  {/each}
</div>

<style>
  .bar {
    display: flex;
    overflow-x: auto;
    font-size: 13px;
    background: #252526;
    user-select: none;
  }

  .tab {
    display: flex;
    flex: none;
    align-items: center;
    border-right: 1px solid #1e1e1e;
    color: #9d9d9d;
  }

  .tab.active {
    color: #e6e6e6;
    background: #1e1e1e;
  }

  button {
    border: 0;
    color: inherit;
    font: inherit;
    background: none;
    cursor: default;
  }

  .name {
    padding: 6px 4px 6px 12px;
  }

  .deleted {
    font-style: italic;
  }

  .close {
    width: 24px;
    padding: 6px 0;
  }

  .close:hover {
    color: #e6e6e6;
  }
</style>
