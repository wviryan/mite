<script module lang="ts">
  import { register } from "../keys/commands";
  import { createWorktree, listWorktrees, pickFolder, type Worktree } from "../root";
  import { workspaces } from "./workspaces.svelte";

  /** The last failure to open a folder, at startup or from the picker. */
  export const folderStatus = $state({ error: "" });
  /**
   * `from` is the folder a new worktree is cut from, null while the picker is closed; `choices` are the worktrees it
   * offers and `naming` is set while it asks for the new branch's name.
   */
  const picker = $state({ from: null as string | null, choices: [] as Worktree[], naming: false });

  /**
   * In a repository, offers the active folder's worktrees that aren't open yet, a new worktree and any other folder;
   * outside one it goes straight to the folder dialog.
   */
  export async function openFolder() {
    await reportingErrors(async () => {
      const active = workspaces.activeRoot;
      const open = new Set(workspaces.list.map((workspace) => workspace.root));
      const worktrees = active ? await listWorktrees(active) : [];
      if (worktrees.length === 0) return openOther();
      picker.choices = worktrees.filter((worktree) => !open.has(worktree.path));
      picker.naming = false;
      picker.from = active;
    });
  }

  /** Asks for a folder and opens it as a tab, or focuses its tab when it is already open. */
  async function openOther() {
    close();
    await reportingErrors(async () => {
      const root = await pickFolder();
      if (root) workspaces.open(root);
    });
  }

  function openWorktree(path: string) {
    close();
    workspaces.open(path);
  }

  async function openNew(branch: string) {
    const from = picker.from;
    if (!from || !branch) return;
    close();
    await reportingErrors(async () => workspaces.open(await createWorktree(from, branch)));
  }

  function close() {
    picker.from = null;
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
  <div class="backdrop" role="presentation" onclick={close}>
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <div class="picker" role="listbox" tabindex="-1" bind:this={list} {onkeydown} onclick={(e) => e.stopPropagation()}>
      {#if picker.naming}
        <form
          onsubmit={(e) => {
            e.preventDefault();
            void openNew(branch.trim());
          }}
        >
          <input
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
            <span class="name">{worktree.path.split("/").pop()}</span>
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
    border: 1px solid var(--control-border);
    border-radius: 6px;
    background: var(--panel);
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
    color: var(--text);
    font: inherit;
    font-size: 14px;
    text-align: left;
    background: none;
    cursor: default;
  }

  /* .picker outranks the app-wide hover color. */
  .picker button:hover,
  .picker button:focus {
    outline: none;
    background: var(--selection);
  }

  input {
    box-sizing: border-box;
    width: 100%;
    padding: 6px 8px;
    border: 1px solid var(--control-border);
    border-radius: 4px;
    color: var(--text);
    font: inherit;
    font-size: 14px;
    background: var(--bg);
    outline: none;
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
