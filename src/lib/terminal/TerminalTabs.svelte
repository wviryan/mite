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
  import { openFile } from "../editor/files.svelte";
  import Terminal from "./Terminal.svelte";

  let { workspace }: { workspace: Workspace } = $props();

  const terminals = $derived(workspace.terminals);
  // Only the focused folder's shown terminal takes keyboard focus.
  const visible = $derived(workspaces.activeRoot === workspace.root && terminals.shown && !screen.shown);

  $effect(() => {
    if (visible) terminals.seen();
  });
</script>

<!-- Hidden while the editor or the settings show; it stays mounted so the shells keep running. -->
{#if terminals.list.length}
  <section class={{ hidden: !terminals.shown || screen.shown }}>
    <div class="tabs">
      {#each terminals.list as tab (tab.key)}
        <div class={["tab", { active: tab.key === terminals.activeKey }]} title={tab.title}>
          <button class="name" onclick={() => terminals.focus(tab.key)}>
            {#if tab.status}
              <span class={["mark", tab.status]} role="img" aria-label={tab.status}></span>
            {/if}
            <span class="label">{tab.title}</span>
          </button>
          <button class={["close", { rang: tab.rang }]} aria-label="Close" onclick={() => terminals.close(tab.key)}>
            {tab.rang ? "●" : "×"}
          </button>
        </div>
      {/each}
    </div>
    <!-- Inactive terminals stay mounted, so their shells keep running and their scrollback stays. -->
    {#each terminals.list as tab (tab.key)}
      <Terminal
        cwd={tab.cwd ?? workspace.root}
        active={visible && tab.key === terminals.activeKey}
        onexit={() => terminals.close(tab.key)}
        ontitle={(title) => terminals.rename(tab.key, title)}
        onring={() => terminals.ring(tab.key)}
        onopen={(path, line, column) => {
          terminals.shown = false;
          void openFile(workspace, path, line, false, column);
        }}
      />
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

  .name {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .mark {
    flex: none;
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--dim);
  }

  .working {
    background: var(--accent);
    animation: pulse 1.2s ease-in-out infinite;
  }

  @keyframes pulse {
    50% {
      opacity: 0.25;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .working {
      animation: none;
    }
  }

  /* Programs set long titles. */
  .label {
    max-width: 220px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .rang {
    color: var(--accent);
  }
</style>
