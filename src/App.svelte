<script lang="ts">
  import { dispatchKey, keymapStatus, loadKeymap } from "./lib/keys/bindings.svelte";
  import Editor from "./lib/editor/Editor.svelte";
  import { editorStatus, openFile } from "./lib/editor/files.svelte";
  import TabBar from "./lib/editor/TabBar.svelte";
  import TerminalTabs from "./lib/terminal/TerminalTabs.svelte";
  import FileTree from "./lib/tree/FileTree.svelte";

  loadKeymap();
</script>

<svelte:window onkeydowncapture={dispatchKey} />

<div class="app">
  <FileTree onopen={openFile} />
  <main>
    <TabBar />
    <Editor />
    <TerminalTabs />
    {#if editorStatus.error}
      <p>{editorStatus.error}</p>
    {/if}
    {#if keymapStatus.error}
      <p>keybindings.json: {keymapStatus.error}</p>
    {/if}
  </main>
</div>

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

  .app > :global(nav) {
    border-right: 1px solid #333;
  }

  main {
    display: grid;
    grid-template-rows: auto 1fr auto auto auto;
    min-width: 0;
  }

  p {
    margin: 0;
    padding: 4px 8px;
    font-size: 12px;
    color: #f48771;
  }
</style>
