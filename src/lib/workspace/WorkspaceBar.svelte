<script module lang="ts">
  import { register } from "../keys/commands";
  import { pickFolder } from "../root";
  import { workspaces } from "./workspaces.svelte";

  /** The last failure to open a folder, at startup or from the picker. */
  export const folderStatus = $state({ error: "" });

  /** Asks for a folder and opens it as a tab, or focuses its tab when it is already open. */
  export async function openFolder() {
    try {
      const root = await pickFolder();
      if (root) workspaces.open(root);
      folderStatus.error = "";
    } catch (error) {
      folderStatus.error = String(error);
    }
  }

  register("workspace.open", () => void openFolder());
  // Closing unmounts the folder's terminals, which kills their shells.
  register("workspace.close", () => workspaces.activeRoot && workspaces.close(workspaces.activeRoot));
</script>

<div class="bar">
  {#each workspaces.list as workspace (workspace.root)}
    <div class={["tab", { active: workspace.root === workspaces.activeRoot }]} title={workspace.root}>
      <button class="name" onclick={() => workspaces.open(workspace.root)}>
        {workspace.root.split("/").pop() || workspace.root}
      </button>
      <button class="close" aria-label="Close folder" onclick={() => workspaces.close(workspace.root)}>×</button>
    </div>
  {/each}
</div>

<style>
  .bar {
    display: flex;
    overflow-x: auto;
    font-size: 13px;
    background: #252526;
    border-bottom: 1px solid #333;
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

  .close {
    width: 24px;
    padding: 6px 0;
  }

  .close:hover {
    color: #e6e6e6;
  }
</style>
