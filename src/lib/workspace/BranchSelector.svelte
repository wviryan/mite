<script lang="ts">
  import BranchLabel from "./BranchLabel.svelte";
  import FilterPopup from "./FilterPopup.svelte";
  import { folderStatus } from "./FolderPicker.svelte";
  import {
    branchLabel,
    filterBranches,
    workspaces,
    type Branch,
    type BranchInfo,
    type Workspace,
  } from "./workspaces.svelte";

  // The checked-out branch, switched from a list of the folder's branches.
  let { workspace, info }: { workspace: Workspace; info: BranchInfo } = $props();

  let open = $state(false);
  // Another folder's branches are another list.
  $effect(() => {
    void workspace;
    open = false;
  });

  /** Opens on the branches git already knows of, then fetches for newer ones. */
  async function show() {
    open = true;
    const shown = workspace;
    try {
      await shown.refreshBranches();
      await shown.fetchBranches();
      // Only an earlier fetch failure is this one's to clear.
      if (folderStatus.error.startsWith("Fetch: ")) folderStatus.error = "";
    } catch (error) {
      folderStatus.error = `Fetch: ${error}`;
    }
  }

  async function switchTo(branch: Branch) {
    try {
      await workspaces.switchBranch(workspace, branch);
      folderStatus.error = "";
    } catch (error) {
      folderStatus.error = String(error);
    }
  }
</script>

<span class="picker">
  <!-- Not taking the mouse press leaves focus in the editor or terminal, where the popup returns it. -->
  <button
    title="Switch branch"
    aria-haspopup="dialog"
    aria-expanded={open}
    onmousedown={(event) => event.preventDefault()}
    onclick={() => void show()}
  >
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="4.5" cy="3.5" r="1.5" />
      <circle cx="4.5" cy="12.5" r="1.5" />
      <circle cx="11.5" cy="5.5" r="1.5" />
      <path d="M4.5 5v6M11.5 7c0 3-4 2.500-6.500 4" />
    </svg>
    <BranchLabel {info} />
  </button>
  {#if open}
    <FilterPopup
      items={workspace.branches}
      key={({ remote, name }) => `${remote ?? ""}:${name}`}
      label={branchLabel}
      chosen={(branch) => branch.current}
      filter={filterBranches}
      note={(branch) => (branch.worktree ? "worktree" : "")}
      placeholder="Switch branch"
      onpick={(branch) => void switchTo(branch)}
      onclose={() => (open = false)}
    />
  {/if}
</span>

<style>
  .picker {
    position: relative;
    display: flex;
    min-width: 0;
  }

  /* The button sits at the window's edge, so the popup opens rightwards instead of centred. */
  .picker :global(.panel) {
    left: 0;
    transform: none;
  }

  button {
    display: flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
    padding: 2px 6px;
    border: 0;
    border-radius: 4px;
    color: inherit;
    background: none;
    cursor: default;
  }

  /* A long name is cut off rather than widening its column. */
  button :global(span) {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  svg {
    flex: none;
    width: 14px;
    height: 14px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.2;
  }
</style>
