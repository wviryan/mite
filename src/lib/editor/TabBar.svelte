<script lang="ts">
  import type { Workspace } from "../workspace/workspaces.svelte";
  import { iconFor } from "../icons/icons";
  import { baseName } from "../workspace/paths";
  import { closeTab } from "./files.svelte";
  import { isDirty } from "./tabs.svelte";

  let { workspace }: { workspace: Workspace } = $props();
</script>

<div class="tabs">
  {#each workspace.tabs.list as tab (tab.path)}
    {const name = $derived(baseName(tab.path))}
    <div class={["tab", { active: tab.path === workspace.tabs.activePath }]} title={tab.path}>
      <button
        class={["name", { deleted: tab.deleted, preview: tab.preview }]}
        onclick={() => workspace.tabs.focus(tab.path)}
        ondblclick={() => workspace.tabs.keep(tab.path)}
      >
        <img src={iconFor(name, false)} alt="" />{name}{tab.deleted ? " (deleted)" : ""}
      </button>
      <button
        class={["close", { dirty: isDirty(tab) }]}
        aria-label="Close"
        onclick={() => closeTab(workspace, tab.path)}
      >
        {isDirty(tab) ? "●" : "×"}
      </button>
    </div>
  {/each}
</div>

<style>
  /* With no file open the bar takes no room, so no second line shows under the folder bar's. */
  .tabs:not(:has(.tab))::after {
    content: none;
  }

  .name {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  img {
    width: 16px;
    height: 16px;
  }

  .deleted,
  .preview {
    font-style: italic;
  }
</style>
