<script lang="ts">
  import Terminal from "./Terminal.svelte";
  import { terminals } from "./terminals.svelte";
</script>

{#if terminals.list.length}
  <section>
    <div class="bar">
      {#each terminals.list as tab (tab.key)}
        <div class={["tab", { active: tab.key === terminals.activeKey }]}>
          <button class="name" onclick={() => terminals.focus(tab.key)}>{tab.title}</button>
          <button class="close" aria-label="Close" onclick={() => terminals.close(tab.key)}>×</button>
        </div>
      {/each}
    </div>
    <!-- Inactive terminals stay mounted, so their shells keep running and their scrollback stays. -->
    {#each terminals.list as tab (tab.key)}
      <Terminal active={tab.key === terminals.activeKey} />
    {/each}
  </section>
{/if}

<style>
  section {
    display: grid;
    grid-template-rows: auto 1fr;
    height: 40vh;
    border-top: 1px solid #333;
  }

  .bar {
    display: flex;
    overflow-x: auto;
    font-size: 13px;
    background: #252526;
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
