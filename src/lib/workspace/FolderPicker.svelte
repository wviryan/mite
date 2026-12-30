<script module lang="ts">
  import { register } from "../keys/commands";
  import { listWorktrees, pickFolder, type Worktree } from "../root";
  import { workspaces } from "./workspaces.svelte";

  /** The last failure to open a folder, at startup or from the picker. */
  export const folderStatus = $state({ error: "" });
  /** The worktrees the picker offers; empty while it is closed. */
  const picker = $state({ choices: [] as Worktree[] });

  /**
   * Offers the active folder's worktrees that aren't open yet, plus any other folder; with no such worktree it goes
   * straight to the folder dialog.
   */
  export async function openFolder() {
    await reportingErrors(async () => {
      const active = workspaces.activeRoot;
      const open = new Set(workspaces.list.map((workspace) => workspace.root));
      const choices = active ? (await listWorktrees(active)).filter((worktree) => !open.has(worktree.path)) : [];
      if (choices.length > 0) picker.choices = choices;
      else await openOther();
    });
  }

  /** Asks for a folder and opens it as a tab, or focuses its tab when it is already open. */
  async function openOther() {
    picker.choices = [];
    await reportingErrors(async () => {
      const root = await pickFolder();
      if (root) workspaces.open(root);
    });
  }

  function openWorktree(path: string) {
    picker.choices = [];
    workspaces.open(path);
  }

  async function reportingErrors(run: () => Promise<void>) {
    try {
      await run();
      folderStatus.error = "";
    } catch (error) {
      folderStatus.error = String(error);
    }
  }

  register("workspace.open", () => void openFolder());
</script>

<script lang="ts">
  let list = $state<HTMLElement>();

  $effect(() => {
    if (picker.choices.length > 0) list?.querySelector("button")?.focus();
  });

  /** Arrow keys move between the choices, Esc closes; Enter clicks the focused button natively. */
  function onkeydown(event: KeyboardEvent) {
    const buttons = [...(list?.querySelectorAll("button") ?? [])];
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "Escape") picker.choices = [];
    else if (event.key === "ArrowDown") buttons[(index + 1) % buttons.length]?.focus();
    else if (event.key === "ArrowUp") buttons[(index - 1 + buttons.length) % buttons.length]?.focus();
    else return;
    event.preventDefault();
  }
</script>

{#if picker.choices.length > 0}
  <div class="backdrop" role="presentation" onclick={() => (picker.choices = [])}>
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <div class="picker" role="listbox" tabindex="-1" bind:this={list} {onkeydown} onclick={(e) => e.stopPropagation()}>
      {#each picker.choices as worktree (worktree.path)}
        <button onclick={() => openWorktree(worktree.path)} title={worktree.path}>
          <span class="name">{worktree.path.split("/").pop()}</span>
          <span class="branch">{worktree.branch ?? "detached"}</span>
          <span class="path">{worktree.path}</span>
        </button>
      {/each}
      <button onclick={() => void openOther()}><span class="name">Other folder…</span></button>
    </div>
  </div>
{/if}

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 10;
    display: flex;
    justify-content: center;
    align-items: flex-start;
    padding-top: 15vh;
  }

  .picker {
    display: flex;
    flex-direction: column;
    width: min(560px, 90vw);
    padding: 4px;
    border: 1px solid #454545;
    border-radius: 6px;
    background: #252526;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
    outline: none;
  }

  button {
    display: grid;
    grid-template-columns: auto 1fr;
    column-gap: 8px;
    padding: 6px 10px;
    border: 0;
    border-radius: 4px;
    color: #e6e6e6;
    font: inherit;
    font-size: 13px;
    text-align: left;
    background: none;
    cursor: default;
  }

  button:hover,
  button:focus {
    outline: none;
    background: #04395e;
  }

  .branch {
    color: #9d9d9d;
  }

  .path {
    grid-column: 1 / -1;
    overflow: hidden;
    font-size: 11px;
    color: #7f7f7f;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
