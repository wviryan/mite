<script module lang="ts">
  import { getCurrentWebview } from "@tauri-apps/api/webview";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { register } from "../keys/commands";
  import { copyInto, filterFolders } from "./api";
  import { closeWorkspace } from "./lifecycle";
  import { drag } from "../tree/drag.svelte";
  import { workspaces, workspaceStatus } from "../workspace/workspaces.svelte";
  import { baseName } from "../workspace/paths";
  import { dropFiles } from "../terminal/drop";
  import BranchLabel from "../git/BranchLabel.svelte";

  // Closing unmounts the folder's terminals, which kills their shells; unsaved edits ask first.
  register("workspace.close", () => void (workspaces.active && closeWorkspace(workspaces.active)));
</script>

<script lang="ts">
  // Folders dropped from Finder onto the bar open as folder tabs; files and folders dropped onto a tree are
  // copied into the folder under them, the root on its empty area; onto a terminal, their paths are typed into it.
  // The one listener for Finder drops.
  $effect(() => {
    const unlisten = getCurrentWebview().onDragDropEvent(async ({ payload }) => {
      if (payload.type !== "drop") return;
      // Typed as physical, but macOS reports CSS px, measured from the window's top, title bar included.
      const { height } = await getCurrentWindow().innerSize();
      const titleBar = height / devicePixelRatio - innerHeight;
      const { x, y } = payload.position;
      const under = document.elementFromPoint(x, y - titleBar);
      if (under?.closest("[data-drop='bar']")) {
        for (const path of await filterFolders(payload.paths)) workspaces.open(path);
        return;
      }
      const terminal = under?.closest("[data-terminal]");
      if (terminal) return void dropFiles(terminal, payload.paths);
      const tree = under?.closest<HTMLElement>("[data-tree]");
      if (!tree) return;
      const dir = under!.closest<HTMLElement>("[data-drop]")?.dataset.drop ?? tree.dataset.tree!;
      workspaceStatus.error = "";
      await copyInto(payload.paths, dir).catch((error) => (workspaceStatus.error = String(error)));
    });
    return () => void unlisten.then((stop) => stop());
  });
</script>

<div class={["bar tabs", { drop: drag.current?.target === "bar" }]} data-drop="bar">
  {#each workspaces.list as workspace (workspace.root)}
    <div class={["tab", { active: workspace.root === workspaces.activeRoot }]} title={workspace.root}>
      <button class="name" onclick={() => workspaces.open(workspace.root)}>
        {baseName(workspace.root) || workspace.root}
        {#if workspace.git.branch}<span class="branch"><BranchLabel info={workspace.git.branch} /></span>{/if}
      </button>
      <button class="close" aria-label="Close folder" onclick={() => closeWorkspace(workspace)}>×</button>
    </div>
  {/each}
</div>

<style>
  .tab {
    margin-top: 4px;
    border-radius: 6px 6px 0 0;
  }

  .bar.drop {
    background: color-mix(in srgb, var(--accent) 25%, var(--panel));
  }

  .branch {
    margin-left: 6px;
    font-size: 11px;
    opacity: 0.6;
  }
</style>
