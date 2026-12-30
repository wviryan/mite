<script lang="ts">
  import { dispatchKey, keymapStatus, loadKeymap } from "./lib/keys/bindings.svelte";
  import Editor from "./lib/editor/Editor.svelte";
  import { editorStatus } from "./lib/editor/files.svelte";
  import TabBar from "./lib/editor/TabBar.svelte";
  import { rootPath } from "./lib/root";
  import TerminalTabs from "./lib/terminal/TerminalTabs.svelte";
  import FileTree from "./lib/tree/FileTree.svelte";
  import { workspaces } from "./lib/workspace/workspaces.svelte";

  let startupError = $state("");

  loadKeymap();
  rootPath.then(
    (root) => root && workspaces.open(root),
    (error) => (startupError = String(error)),
  );
</script>

<svelte:window onkeydowncapture={dispatchKey} />

<div class="app">
  <!-- Every open folder stays mounted, hidden unless focused, so its editor state and shells live on. -->
  {#each workspaces.list as workspace (workspace.root)}
    <div class={["workspace", { hidden: workspace.root !== workspaces.activeRoot }]}>
      <FileTree {workspace} />
      <main>
        <!-- Editor and terminals take turns in the main area; both stay mounted so tabs and shells survive a switch. -->
        <div class={["editor", { hidden: workspace.terminals.shown }]}>
          <TabBar {workspace} />
          <Editor {workspace} />
        </div>
        <TerminalTabs {workspace} />
        {@render messages()}
      </main>
    </div>
  {:else}
    <nav><p class="empty">{startupError || "No folder open"}</p></nav>
    <main>{@render messages()}</main>
  {/each}
</div>

{#snippet messages()}
  {#if editorStatus.error}
    <p>{editorStatus.error}</p>
  {/if}
  {#if keymapStatus.error}
    <p>keybindings.json: {keymapStatus.error}</p>
  {/if}
{/snippet}

<style>
  :global(body) {
    margin: 0;
    font-family: system-ui, sans-serif;
    color: #e6e6e6;
    background: #1e1e1e;
  }

  .app {
    display: grid;
    grid-template-columns: 250px 1fr;
    grid-template-rows: 100vh;
  }

  .workspace {
    display: contents;
  }

  .app :global(nav) {
    border-right: 1px solid #333;
  }

  main {
    display: grid;
    grid-template-rows: 1fr auto auto;
    min-width: 0;
    min-height: 0;
  }

  main > :global(section),
  .editor {
    grid-row: 1;
    grid-column: 1;
  }

  .editor {
    display: grid;
    grid-template-rows: auto 1fr;
    min-height: 0;
  }

  .hidden {
    display: none;
  }

  p {
    margin: 0;
    padding: 4px 8px;
    font-size: 12px;
    color: #f48771;
  }

  .empty {
    color: inherit;
    font-size: 13px;
  }
</style>
