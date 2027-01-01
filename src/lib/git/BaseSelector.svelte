<script lang="ts">
  import FilterPopup from "../ui/FilterPopup.svelte";
  import type { Workspace } from "../workspace/workspaces.svelte";
  import { baseLabel, filterCommits } from "./git";

  // The commit the folder's tree colors and gutter marks compare against.
  let { workspace }: { workspace: Workspace } = $props();

  let open = $state(false);
  // Another folder's commits are another list.
  $effect(() => {
    void workspace;
    open = false;
  });
  // A pinned commit that fell off the list is shown by hash.
  const shown = $derived(
    workspace.git.selectedBase
      ? baseLabel(workspace.git.selectedBase)
      : workspace.git.base.kind === "commit"
        ? workspace.git.base.hash.slice(0, 7)
        : "",
  );
</script>

<span class="picker">
  <!-- Not taking the mouse press leaves focus in the editor or terminal, where the popup returns it. -->
  <button
    title="Diff base"
    aria-haspopup="dialog"
    aria-expanded={open}
    onmousedown={(event) => event.preventDefault()}
    onclick={() => (open = true)}
  >
    {shown}
  </button>
  {#if open}
    <FilterPopup
      items={workspace.git.commits}
      key={(commit) => commit.hash}
      label={baseLabel}
      chosen={(commit) => commit.hash === workspace.git.selectedBase?.hash}
      filter={filterCommits}
      placeholder="Filter commits"
      onpick={(commit) => workspace.git.chooseBase(commit)}
      onclose={() => (open = false)}
    />
  {/if}
</span>

<style>
  .picker {
    position: relative;
    display: flex;
    min-width: 0;
    max-width: 360px;
  }

  button {
    overflow: hidden;
    padding: 2px 6px;
    border: 0;
    border-radius: 4px;
    white-space: nowrap;
    text-overflow: ellipsis;
    color: inherit;
    background: none;
    cursor: default;
  }
</style>
