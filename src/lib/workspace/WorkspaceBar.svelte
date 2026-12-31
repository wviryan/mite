<script module lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { getCurrentWebview } from "@tauri-apps/api/webview";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { closeWorkspace } from "../editor/files.svelte";
  import { register } from "../keys/commands";
  import { drag } from "../tree/drag.svelte";
  import { workspaces } from "./workspaces.svelte";
  import BranchLabel from "./BranchLabel.svelte";

  // Closing unmounts the folder's terminals, which kills their shells; unsaved edits ask first.
  register("workspace.close", () => void (workspaces.active && closeWorkspace(workspaces.active)));
</script>

<script lang="ts">
  // Folders dropped from Finder onto the bar open as folder tabs.
  $effect(() => {
    const unlisten = getCurrentWebview().onDragDropEvent(async ({ payload }) => {
      if (payload.type !== "drop") return;
      // Typed as physical, but macOS reports CSS px, measured from the window's top, title bar included.
      const { height } = await getCurrentWindow().innerSize();
      const titleBar = height / devicePixelRatio - innerHeight;
      const { x, y } = payload.position;
      if (!document.elementFromPoint(x, y - titleBar)?.closest("[data-drop='bar']")) return;
      for (const path of await invoke<string[]>("folders", { paths: payload.paths })) workspaces.open(path);
    });
    return () => void unlisten.then((stop) => stop());
  });
</script>

<div class={["bar", { drop: drag.current?.target === "bar" }]} data-drop="bar">
  {#each workspaces.list as workspace (workspace.root)}
    <div class={["tab", { active: workspace.root === workspaces.activeRoot }]} title={workspace.root}>
      <button class="name" onclick={() => workspaces.open(workspace.root)}>
        {workspace.root.split("/").pop() || workspace.root}
        {#if workspace.branch}<span class="branch"><BranchLabel info={workspace.branch} /></span>{/if}
      </button>
      <button class="close" aria-label="Close folder" onclick={() => closeWorkspace(workspace)}>×</button>
    </div>
  {/each}
</div>

<style>
  .bar {
    display: flex;
    overflow-x: auto;
    font-size: 14px;
    background: var(--panel);
    border-bottom: 1px solid var(--border);
    user-select: none;
  }

  .bar.drop {
    background: color-mix(in srgb, var(--accent) 25%, var(--panel));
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
    box-shadow: inset 0 -2px 0 var(--accent);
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

  .branch {
    margin-left: 6px;
    font-size: 11px;
    opacity: 0.6;
  }

  .close {
    width: 24px;
    padding: 6px 0;
  }

  .close:hover {
    color: var(--text);
  }
</style>
