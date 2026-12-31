<script module lang="ts">
  import { register } from "../keys/commands";
  import { screen } from "../settings/settings.svelte";
  import { type Workspace, workspaces } from "../workspace/workspaces.svelte";

  // Both leave the settings screen, so what they did is seen.
  register("terminal.newTab", () => {
    screen.shown = false;
    workspaces.active?.terminals.add();
  });
  register("terminal.toggle", () => {
    screen.shown = false;
    workspaces.active?.terminals.toggle();
  });
</script>

<script lang="ts">
  import Terminal from "./Terminal.svelte";

  let { workspace }: { workspace: Workspace } = $props();

  const terminals = $derived(workspace.terminals);
  // Only the focused folder's shown terminal takes keyboard focus.
  const visible = $derived(workspaces.activeRoot === workspace.root && terminals.shown && !screen.shown);
</script>

<!-- Hidden while the editor or the settings show; it stays mounted so the shells keep running. -->
{#if terminals.list.length}
  <section class={{ hidden: !terminals.shown || screen.shown }}>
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
      <Terminal cwd={tab.cwd ?? workspace.root} active={visible && tab.key === terminals.activeKey} />
    {/each}
  </section>
{/if}

<style>
  section {
    display: grid;
    grid-template-rows: auto 1fr;
    min-height: 0;
  }

  .hidden {
    display: none;
  }

  .bar {
    display: flex;
    overflow-x: auto;
    font-size: 14px;
    background: var(--panel);
    user-select: none;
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
    box-shadow: inset 0 2px 0 var(--accent);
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
    color: var(--text);
  }
</style>
