<script lang="ts">
  import { baseName } from "../workspace/paths";
  import { close, openNew, openOther, openWorktree, picker } from "./folders.svelte";

  let list = $state<HTMLElement>();
  let branch = $state("");

  $effect(() => {
    if (picker.from) list?.querySelector<HTMLElement>(picker.naming ? "input" : "button")?.focus();
  });

  function nameWorktree() {
    branch = "";
    picker.naming = true;
  }

  /** Arrow keys move between the choices, Esc closes; Enter clicks the focused button or submits the name natively. */
  function onkeydown(event: KeyboardEvent) {
    const buttons = [...(list?.querySelectorAll("button") ?? [])];
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "Escape") close();
    else if (event.key === "ArrowDown") buttons[(index + 1) % buttons.length]?.focus();
    else if (event.key === "ArrowUp") buttons[(index - 1 + buttons.length) % buttons.length]?.focus();
    else return;
    event.preventDefault();
  }
</script>

{#if picker.from}
  <div class="popup-backdrop centered" role="presentation" onclick={close}>
    <div
      class="popup picker"
      role="listbox"
      tabindex="-1"
      bind:this={list}
      {onkeydown}
      onclick={(e) => e.stopPropagation()}
    >
      {#if picker.naming}
        <form
          onsubmit={(e) => {
            e.preventDefault();
            void openNew(branch.trim());
          }}
        >
          <input
            class="popup-input"
            bind:value={branch}
            placeholder="Branch name for the new worktree"
            spellcheck="false"
            autocomplete="off"
            autocapitalize="off"
          />
        </form>
      {:else}
        {#each picker.choices as worktree (worktree.path)}
          <button onclick={() => openWorktree(worktree.path)} title={worktree.path}>
            <span class="name">{baseName(worktree.path)}</span>
            <span class="branch">{worktree.branch ?? "detached"}</span>
            <span class="path">{worktree.path}</span>
          </button>
        {/each}
        <button onclick={nameWorktree}><span class="name">New worktree…</span></button>
        <button onclick={() => void openOther()}><span class="name">Other folder…</span></button>
      {/if}
    </div>
  </div>
{/if}

<style>
  .picker {
    display: flex;
    flex-direction: column;
    width: min(560px, 90vw);
    outline: none;
  }

  button {
    display: grid;
    grid-template-columns: auto 1fr;
    column-gap: 8px;
    padding: 6px 10px;
    border: 0;
    border-radius: 4px;
    color: var(--text);
    font: inherit;
    font-size: 14px;
    text-align: left;
    background: none;
    cursor: default;
  }

  /* Focus is the selection here; .picker outranks the app-wide hover color, so it stays on a hovered button. */
  .picker button:focus {
    outline: none;
    background: var(--selection);
  }

  .branch {
    color: var(--dim);
  }

  .path {
    grid-column: 1 / -1;
    overflow: hidden;
    font-size: 11px;
    color: var(--muted);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
