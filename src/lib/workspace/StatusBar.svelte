<script lang="ts">
  import { shortcuts } from "../keys/bindings.svelte";
  import { runCommand } from "../keys/commands";
  import BaseSelector from "./BaseSelector.svelte";
  import BranchLabel from "./BranchLabel.svelte";
  import { workspaces } from "./workspaces.svelte";

  const workspace = $derived(workspaces.active);
  const chord = $derived(shortcuts.keymap["settings.toggle"]);
</script>

<footer>
  {#if workspace?.branch}
    <div class="center">
      <div class="branch">
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <circle cx="4.5" cy="3.5" r="1.5" />
          <circle cx="4.5" cy="12.5" r="1.5" />
          <circle cx="11.5" cy="5.5" r="1.5" />
          <path d="M4.5 5v6M11.5 7c0 3-4 2.500-6.500 4" />
        </svg>
        <BranchLabel info={workspace.branch} />
      </div>
      <BaseSelector {workspace} />
    </div>
  {/if}
  <button aria-label="Settings" onclick={() => runCommand("settings.toggle")}>
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="2" />
      <circle cx="8" cy="8" r="4.5" />
      <path d="M8 1v2.500M8 12.500V15M1 8h2.500M12.500 8H15M3 3l1.8 1.8M11.2 11.2 13 13M13 3l-1.8 1.8M4.8 11.2 3 13" />
    </svg>
    <span class="tip">Settings{chord ? ` (${chord})` : ""}</span>
  </button>
</footer>

<style>
  /* Equal side columns keep the branch in the middle of the bar. */
  footer {
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
    gap: 12px;
    min-width: 0;
    height: 24px;
    padding: 0 8px;
    font-size: 13px;
    color: var(--dim);
    background: var(--status);
    border-top: 1px solid var(--border);
    user-select: none;
  }

  .center {
    display: flex;
    grid-column: 2;
    align-items: center;
    gap: 12px;
    min-width: 0;
  }

  .branch {
    display: flex;
    flex: none;
    align-items: center;
    gap: 4px;
  }

  svg {
    width: 14px;
    height: 14px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.2;
  }

  button {
    position: relative;
    display: flex;
    grid-column: 3;
    justify-self: end;
    padding: 2px 4px;
    border: 0;
    color: inherit;
    background: none;
    cursor: default;
  }

  button:hover {
    color: var(--text);
  }

  .tip {
    position: absolute;
    right: 0;
    bottom: calc(100% + 6px);
    display: none;
    padding: 4px 8px;
    border: 1px solid var(--control-border);
    border-radius: 4px;
    white-space: nowrap;
    background: var(--panel);
  }

  button:hover .tip {
    display: block;
  }
</style>
