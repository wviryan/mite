<script lang="ts">
  import type { Workspace } from "../workspace/workspaces.svelte";
  import { iconFor } from "../icons/icons";
  import { closeTab } from "./files.svelte";
  import { isDirty } from "./tabs.svelte";

  let { workspace }: { workspace: Workspace } = $props();
</script>

<div class="bar">
  {#each workspace.tabs.list as tab (tab.path)}
    {const name = $derived(tab.path.split("/").pop()!)}
    <div class={["tab", { active: tab.path === workspace.tabs.activePath }]} title={tab.path}>
      <button class={["name", { deleted: tab.deleted }]} onclick={() => workspace.tabs.focus(tab.path)}>
        <img src={iconFor(name, false)} alt="" />{name}{tab.deleted ? " (deleted)" : ""}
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
    font-size: 14px;
    background: var(--panel);
    user-select: none;
  }

  .tab {
    display: flex;
    flex: none;
    align-items: center;
    border-right: 1px solid var(--bg);
    color: var(--dim);
  }

  .tab.active {
    color: var(--text);
    background: var(--bg);
    box-shadow: inset 0 2px 0 var(--accent);
  }

  button {
    border: 0;
    color: inherit;
    font: inherit;
    background: none;
    cursor: default;
  }

  .name {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 4px 6px 12px;
  }

  img {
    width: 16px;
    height: 16px;
  }

  .deleted {
    font-style: italic;
  }

  .close {
    width: 24px;
    padding: 6px 0;
  }

  .close:hover {
    color: var(--text);
  }
</style>
