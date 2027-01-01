<script lang="ts">
  import BranchLabel from "./BranchLabel.svelte";
  import FilterPopup from "../ui/FilterPopup.svelte";
  import { type Workspace, workspaces, workspaceStatus } from "../workspace/workspaces.svelte";
  import { type Branch, type BranchInfo, branchLabel, filterBranches } from "./git";

  // The checked-out branch, switched from a list of the folder's branches.
  let { workspace, info }: { workspace: Workspace; info: BranchInfo } = $props();

  let open = $state(false);
  // Another folder's branches are another list.
  $effect(() => {
    void workspace;
    open = false;
  });

  /** Lists the branches git already knows of; only the fetch button asks the remotes. */
  async function show() {
    open = true;
    try {
      await workspace.git.refreshBranches();
      if (workspaceStatus.error.startsWith("Branches: ")) workspaceStatus.error = "";
    } catch (error) {
      workspaceStatus.error = `Branches: ${error}`;
    }
  }

  async function fetch() {
    try {
      await workspace.git.fetchBranches();
      // Only an earlier fetch failure is this one's to clear.
      if (workspaceStatus.error.startsWith("Fetch: ")) workspaceStatus.error = "";
    } catch (error) {
      workspaceStatus.error = `Fetch: ${error}`;
    }
  }

  async function switchTo(branch: Branch) {
    try {
      await workspaces.switchBranch(workspace, branch);
      workspaceStatus.error = "";
    } catch (error) {
      workspaceStatus.error = String(error);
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
  <button
    class="fetch"
    title="Fetch remotes"
    aria-label="Fetch remotes"
    disabled={workspace.git.fetching}
    onmousedown={(event) => event.preventDefault()}
    onclick={() => void fetch()}
  >
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M8 2.500v8M4.500 7 8 10.500 11.500 7M3 13.500h10" />
    </svg>
  </button>
  {#if open}
    <FilterPopup
      items={workspace.git.branches}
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

  .fetch {
    flex: none;
  }

  .fetch:hover {
    color: var(--text);
  }

  .fetch:disabled {
    opacity: 0.4;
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
