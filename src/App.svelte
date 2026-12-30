<script lang="ts">
  import FileTree from "./lib/tree/FileTree.svelte";
</script>

<div class="app">
  <!-- Opening files comes with the editor tabs. -->
  <FileTree onopen={() => {}} />
  <main>
    <h1>mite</h1>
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
    place-items: center;
  }
</style>
