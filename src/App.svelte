<script lang="ts">
  import { dispatchKey, loadKeymap } from "./lib/keys/bindings.svelte";
  import Editor from "./lib/editor/Editor.svelte";
  import TabBar from "./lib/editor/TabBar.svelte";
  import QuickOpen from "./lib/quickopen/QuickOpen.svelte";
  import { readInitialRoot } from "./lib/app/api";
  import "./lib/app/lifecycle";
  import SearchPanel from "./lib/search/SearchPanel.svelte";
  import { startSession } from "./lib/session/session.svelte";
  import { fontStack, loadSettings, screen, settings, watchConfig } from "./lib/settings/settings.svelte";
  import SettingsScreen from "./lib/settings/SettingsScreen.svelte";
  import TerminalTabs from "./lib/terminal/TerminalTabs.svelte";
  import FileTree from "./lib/tree/FileTree.svelte";
  import FolderPicker from "./lib/app/FolderPicker.svelte";
  import { openFolder } from "./lib/app/folders.svelte";
  import StatusBar from "./lib/app/StatusBar.svelte";
  import Toasts from "./lib/app/Toasts.svelte";
  import WorkspaceBar from "./lib/app/WorkspaceBar.svelte";
  import { refreshBranch, workspaces, workspaceStatus } from "./lib/workspace/workspaces.svelte";
  import WorkspaceSync from "./lib/workspace/WorkspaceSync.svelte";

  // Focus rereads branch labels and git colors: a linked worktree's git dir lives outside its folder, so the
  // watcher misses commits and switches there.
  function refreshGit() {
    for (const workspace of workspaces.list) {
      refreshBranch(workspace);
      workspace.git.changesStale = true;
    }
  }

  $effect(() => document.documentElement.style.setProperty("--mono", fontStack(settings["code.font"])));

  loadKeymap();
  loadSettings();
  watchConfig().catch((error) => (workspaceStatus.error = `Watching settings: ${error}`));
  // The command line's folder opens after the session, so it ends up focused.
  startSession()
    .catch((error) => (workspaceStatus.error = String(error)))
    .then(() => readInitialRoot)
    .then(
      (root) => root && workspaces.open(root),
      (error) => (workspaceStatus.error = String(error)),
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
      <!-- The tree and its folder sync stay mounted while the search shows, so the watcher and open folders live on. -->
      <div class="sidebar">
        <div class={["tree", { hidden: workspace.sidebar !== "tree" }]}>
          <FileTree {workspace} />
          <WorkspaceSync {workspace} />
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
      </main>
    </div>
  {:else}
    <main class="start">
      {#if screen.shown}
        <SettingsScreen />
      {:else}
        <button onclick={openFolder}>Open folder</button>
      {/if}
    </main>
  {/each}
  <StatusBar />
  <Toasts />
</div>

<style>
  :global(:root) {
    --chevron: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6' fill='none' stroke='%23a9afbc'%3E%3Cpath d='m1 1 4 4 4-4'/%3E%3C/svg%3E");
    --ui: "IBM Plex Sans", system-ui, sans-serif;
    --mono: "Lilex", ui-monospace, Menlo, monospace;
    /* Zed's One Dark. */
    --bg: #282c33;
    --panel: #2f343e;
    --status: #3b414d;
    --border: #363c46;
    --control-border: #464b57;
    --text: #dce0e5;
    --dim: #a9afbc;
    --muted: #878a98;
    --hover: #363c46;
    --selection: #454a56;
    --accent: #74ade8;
    --added: #a1c181;
    --modified: #dec184;
    --error: #d07277;
    /* One Dark's softer editor text, shared by the editor and the terminal. */
    --code-text: #acb2be;
    --gutter: #636b78;
    /* Text selection and find matches, shared by the editor, the terminal and the sidebar search. Kept apart from
       --selection, the gray of menus and the file tree. */
    --text-selection: #5f4128;
    --find-match: #d19a66;
    --find-current: #d19a6633;
    --find-current-outline: #ffd885;
    /* Other copies of the selected word, and the matching bracket. */
    --faint-match: #d19a6626;
    --guide: #ffffff14;
    color-scheme: dark;
    accent-color: var(--accent);
  }

  :global(:focus-visible) {
    outline: 1px solid var(--accent);
    outline-offset: -1px;
  }

  :global(button, input, select) {
    font: inherit;
  }

  /* A tab lights up as a whole, not its two buttons; active tabs and pressed toggles keep their own color. */
  :global(button:not(:disabled, [aria-pressed="true"], .tab *):hover),
  :global(.tab:not(.active):hover) {
    background: var(--hover);
  }

  :global(button, .tab) {
    transition: background 80ms;
  }

  :global(::-webkit-scrollbar) {
    width: 8px;
    height: 8px;
  }

  :global(::-webkit-scrollbar-thumb) {
    border-radius: 4px;
    background: #ffffff26;
  }

  :global(::-webkit-scrollbar-thumb:hover) {
    background: #ffffff40;
  }

  :global(::-webkit-scrollbar-track, ::-webkit-scrollbar-corner) {
    background: transparent;
  }

  /* The page itself never scrolls or bounces; the panes scroll on their own. */
  :global(html, body) {
    overflow: hidden;
    overscroll-behavior: none;
  }

  :global(body) {
    margin: 0;
    font-family: var(--ui);
    /* Off so the editor shows the same characters as the terminal, which draws no ligatures. */
    font-variant-ligatures: none;
    color: var(--text);
    background: var(--bg);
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
    border-right: 1px solid var(--border);
    background: var(--panel);
  }

  .tree {
    display: contents;
  }

  main {
    display: grid;
    grid-template-rows: 1fr;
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
    /* A column sized to its content would let long lines push the editor past the window. */
    grid-template: auto 1fr / minmax(0, 1fr);
    min-height: 0;
  }

  .hidden {
    display: none;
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
    border: 1px solid var(--control-border);
    border-radius: 4px;
    color: inherit;
    font-size: 13px;
    background: var(--panel);
  }
</style>
