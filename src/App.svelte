<script lang="ts">
  import { dispatchKey, keymapStatus, loadKeymap } from "./lib/keys/bindings.svelte";
  import Editor from "./lib/editor/Editor.svelte";
  import { editorStatus } from "./lib/editor/files.svelte";
  import TabBar from "./lib/editor/TabBar.svelte";
  import QuickOpen from "./lib/quickopen/QuickOpen.svelte";
  import { initialRoot } from "./lib/root";
  import SearchPanel from "./lib/search/SearchPanel.svelte";
  import { startSession } from "./lib/session/session.svelte";
  import { loadSettings, screen, settingsStatus, watchConfig } from "./lib/settings/settings.svelte";
  import SettingsScreen from "./lib/settings/SettingsScreen.svelte";
  import TerminalTabs from "./lib/terminal/TerminalTabs.svelte";
  import FileTree, { refreshBranch } from "./lib/tree/FileTree.svelte";
  import FolderPicker, { folderStatus, openFolder } from "./lib/workspace/FolderPicker.svelte";
  import StatusBar from "./lib/workspace/StatusBar.svelte";
  import WorkspaceBar from "./lib/workspace/WorkspaceBar.svelte";
  import { workspaces } from "./lib/workspace/workspaces.svelte";

  // Focus rereads branch labels and git colors: a linked worktree's git dir lives outside its folder, so the
  // watcher misses commits and switches there.
  function refreshGit() {
    for (const workspace of workspaces.list) {
      refreshBranch(workspace);
      workspace.changesStale = true;
    }
  }

  loadKeymap();
  loadSettings();
  watchConfig().catch((error) => (folderStatus.error = `Watching settings: ${error}`));
  // The command line's folder opens after the session, so it ends up focused.
  startSession()
    .catch((error) => (folderStatus.error = String(error)))
    .then(() => initialRoot)
    .then(
      (root) => root && workspaces.open(root),
      (error) => (folderStatus.error = String(error)),
    );
</script>

<svelte:window onkeydowncapture={dispatchKey} onfocus={refreshGit} />

<FolderPicker />
<QuickOpen />

<div class="app">
  <WorkspaceBar />
  <!-- Every open folder stays mounted, hidden unless focused, so its editor state and shells live on. -->
  {#each workspaces.list as workspace (workspace.root)}
    <div class={["workspace", { hidden: workspace.root !== workspaces.activeRoot }]}>
      <!-- The tree stays mounted while the search shows, so its folder watcher and open folders live on. -->
      <div class="sidebar">
        <div class={["tree", { hidden: workspace.sidebar !== "tree" }]}>
          <FileTree {workspace} />
        </div>
        {#if workspace.sidebar === "search"}
          <SearchPanel {workspace} />
        {/if}
      </div>
      <main>
        <!-- Editor and terminals take turns in the main area; both stay mounted so tabs and shells survive a switch. -->
        <div class={["editor", { hidden: workspace.terminals.shown || screen.shown }]}>
          <TabBar {workspace} />
          <Editor {workspace} />
        </div>
        <TerminalTabs {workspace} />
        {#if screen.shown && workspace.root === workspaces.activeRoot}
          <SettingsScreen />
        {/if}
        {@render messages()}
      </main>
    </div>
  {:else}
    <main class="start">
      {#if screen.shown}
        <SettingsScreen />
      {:else}
        <button onclick={openFolder}>Open folder</button>
      {/if}
      {@render messages()}
    </main>
  {/each}
  <StatusBar />
</div>

{#snippet messages()}
  {#if folderStatus.error}
    <p>{folderStatus.error}</p>
  {/if}
  {#if editorStatus.error}
    <p>{editorStatus.error}</p>
  {/if}
  {#if keymapStatus.error}
    <p>keybindings.json: {keymapStatus.error}</p>
  {/if}
  {#if settingsStatus.error}
    <p>settings.json: {settingsStatus.error}</p>
  {/if}
{/snippet}

<style>
  /* The page itself never scrolls or bounces; the panes scroll on their own. */
  :global(html, body) {
    overflow: hidden;
    overscroll-behavior: none;
  }

  :global(body) {
    margin: 0;
    font-family: system-ui, sans-serif;
    color: #e6e6e6;
    background: #1e1e1e;
  }

  .app {
    display: grid;
    grid-template-columns: 250px 1fr;
    grid-template-rows: auto 1fr auto;
    height: 100vh;
  }

  .workspace {
    display: contents;
  }

  .app > :global(.bar),
  .app > :global(footer) {
    grid-column: 1 / -1;
  }

  .sidebar {
    display: grid;
    grid-template: minmax(0, 1fr) / minmax(0, 1fr);
    min-height: 0;
    border-right: 1px solid #333;
  }

  .tree {
    display: contents;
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

  .start {
    grid-column: 1 / -1;
    grid-template-rows: none;
    place-content: center;
    justify-items: center;
    gap: 8px;
  }

  .start button {
    padding: 6px 16px;
    border: 1px solid #555;
    border-radius: 4px;
    color: inherit;
    font: inherit;
    font-size: 13px;
    background: #2d2d2d;
  }

  .start button:hover {
    background: #383838;
  }
</style>
