<script module lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { openFile } from "../editor/files.svelte";
  import { iconFor } from "../icons/icons";
  import { register } from "../keys/commands";
  import { folderStatus } from "../workspace/FolderPicker.svelte";
  import { type Workspace, workspaces } from "../workspace/workspaces.svelte";
  import { rank } from "./fuzzy";

  type Search = { workspace: Workspace; query: string; selected: number };
  /** The open quick-open overlay; null while it is closed. */
  let search = $state<Search | null>(null);
  /** The paths it offers; raw, as a deep proxy over a large folder's list makes the first keys slow. */
  let files = $state.raw<string[]>([]);
  /** What had focus before the overlay, to give it back. */
  let returnTo: Element | null = null;

  /** Offers the active folder's files, paths relative to it, its open tabs first. */
  async function show() {
    const workspace = workspaces.active;
    if (!workspace || search) return;
    returnTo = document.activeElement;
    const relative = (path: string) => path.slice(workspace.root.length + 1);
    const tabs = workspace.tabs.list.map((tab) => relative(tab.path));
    files = tabs;
    search = { workspace, query: "", selected: 0 };
    const opened = search;
    try {
      const listed = await invoke<string[]>("list_files", { path: workspace.root });
      if (search === opened) files = [...new Set([...tabs, ...listed.map(relative)])];
    } catch (error) {
      folderStatus.error = String(error);
    }
  }

  function close() {
    search = null;
    files = [];
    if (returnTo instanceof HTMLElement) returnTo.focus();
  }

  function pick(file: string) {
    const workspace = search!.workspace;
    close();
    workspace.terminals.shown = false;
    void openFile(workspace, `${workspace.root}/${file}`);
  }

  register("quickOpen.show", () => void show());
</script>

<script lang="ts">
  let input = $state<HTMLInputElement>();
  let list = $state<HTMLElement>();
  const matches = $derived(search ? rank(search.query, files) : []);

  $effect(() => input?.focus());

  $effect(() => {
    list?.children[search?.selected ?? 0]?.scrollIntoView({ block: "nearest" });
  });

  /** Arrow keys move the selection, Enter opens it, Esc closes. */
  function onkeydown(event: KeyboardEvent) {
    if (!search) return;
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (event.key === "Escape") close();
    else if (step) search.selected = (search.selected + step + matches.length) % (matches.length || 1);
    else if (event.key === "Enter") {
      if (matches[search.selected]) pick(matches[search.selected]);
    } else return;
    event.preventDefault();
  }
</script>

{#if search}
  <div class="backdrop" role="presentation" onclick={close}>
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <div class="panel" onclick={(e) => e.stopPropagation()}>
      <input
        bind:this={input}
        bind:value={search.query}
        oninput={() => search && (search.selected = 0)}
        {onkeydown}
        placeholder="Open file by name"
        spellcheck="false"
        autocomplete="off"
        autocapitalize="off"
      />
      <ul role="listbox" bind:this={list}>
        {#each matches as file, i (file)}
          {const slash = $derived(file.lastIndexOf("/"))}
          {const name = $derived(file.slice(slash + 1))}
          <li role="option" aria-selected={i === search.selected} title={file} onclick={() => pick(file)}>
            <img src={iconFor(name, false)} alt="" />
            <span>{name}</span>
            <span class="folder">{file.slice(0, Math.max(slash, 0))}</span>
          </li>
        {/each}
      </ul>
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

  .panel {
    width: min(560px, 90vw);
    padding: 4px;
    border: 1px solid var(--control-border);
    border-radius: 6px;
    background: var(--panel);
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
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

  ul {
    max-height: 50vh;
    margin: 4px 0 0;
    padding: 0;
    overflow-y: auto;
  }

  li {
    display: flex;
    gap: 8px;
    padding: 4px 10px;
    border-radius: 4px;
    font-size: 14px;
    white-space: nowrap;
    list-style: none;
    cursor: default;
  }

  li:hover {
    background: var(--hover);
  }

  li[aria-selected="true"] {
    background: var(--selection);
  }

  img {
    flex: none;
    align-self: center;
    width: 16px;
    height: 16px;
  }

  .folder {
    overflow: hidden;
    color: var(--muted);
    text-overflow: ellipsis;
  }
</style>
