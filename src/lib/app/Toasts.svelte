<script lang="ts">
  import { editorStatus } from "../editor/files.svelte";
  import { workspaceStatus } from "../workspace/workspaces.svelte";
  import { keymapStatus } from "../keys/bindings.svelte";
  import { settingsStatus } from "../settings/settings.svelte";

  const sources = [
    { status: workspaceStatus, label: "" },
    { status: editorStatus, label: "" },
    { status: keymapStatus, label: "keybindings.json: " },
    { status: settingsStatus, label: "settings.json: " },
  ];
</script>

<div class="toasts">
  {#each sources as { status, label } (status)}
    {#if status.error}
      <div class="toast" role="alert">
        <svg
          width="14"
          height="14"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          aria-hidden="true"
        >
          <path d="M8 2 1.5 13.5h13ZM8 6.5v3M8 11.5v.5" />
        </svg>
        <span>{label}{status.error}</span>
        <button aria-label="Dismiss" onclick={() => (status.error = "")}>×</button>
      </div>
    {/if}
  {/each}
</div>

<style>
  .toasts {
    position: fixed;
    right: 12px;
    bottom: 40px;
    z-index: 10;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 8px;
  }

  .toast {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    max-width: 420px;
    padding: 8px 10px;
    border: 1px solid var(--control-border);
    border-left: 4px solid var(--error);
    border-radius: 4px;
    font-size: 12px;
    background: var(--panel);
  }

  svg {
    flex: none;
    color: var(--error);
  }

  span {
    min-width: 0;
    overflow-wrap: anywhere;
    user-select: text;
    -webkit-user-select: text;
  }

  button {
    flex: none;
    padding: 0 2px;
    border: none;
    color: var(--dim);
    font-size: 14px;
    line-height: 14px;
    background: none;
  }
</style>
