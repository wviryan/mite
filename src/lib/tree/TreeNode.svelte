<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { iconFor } from "../icons/icons";
  import TreeNode from "./TreeNode.svelte";
  import type { Entry } from "./entry";
  import type { Workspace } from "../workspace/workspaces.svelte";

  type Props = {
    entry: Entry;
    workspace: Workspace;
    onopen: (path: string) => void;
    depth?: number;
  };
  let { entry, workspace, onopen, depth = 0 }: Props = $props();

  const open = $derived(workspace.tree.open.has(entry.path));
  let error = $state<string | null>(null);
  let row: HTMLButtonElement;

  const isCursor = $derived(workspace.tree.cursor === entry.path);
  $effect(() => {
    if (isCursor) row.scrollIntoView({ block: "nearest", inline: "nearest" });
  });

  // Lists the folder while open and again whenever it changes on disk.
  $effect(() => {
    if (!open || entry.deleted) return;
    workspace.dirVersion(entry.path);
    let current = true;
    invoke<Entry[]>("list_dir", { path: entry.path }).then(
      (entries) => current && (workspace.tree.listings.set(entry.path, entries), (error = null)),
      (e) => current && (workspace.tree.listings.delete(entry.path), (error = String(e))),
    );
    return () => (current = false);
  });

  const change = $derived(
    entry.deleted
      ? "deleted"
      : (workspace.changes.get(entry.path) ??
          (entry.is_dir && workspace.changedUnder(entry.path) ? "modified" : undefined)),
  );

  function click(event: MouseEvent) {
    if (event.shiftKey) return workspace.tree.extendTo(entry.path);
    if (event.metaKey) return workspace.tree.toggle(entry.path);
    workspace.tree.select(entry.path);
    if (entry.is_dir) workspace.tree.toggleOpen(entry.path);
    else onopen(entry.path);
  }
</script>

<li>
  <button
    bind:this={row}
    class={[
      change,
      {
        ignored: entry.ignored,
        active: entry.path === workspace.tabs.activePath,
        selected: workspace.tree.selected.has(entry.path),
      },
    ]}
    style:--depth={depth}
    onclick={click}
  >
    <span class="chevron">
      {#if entry.is_dir}
        <svg class={{ open }} viewBox="0 0 16 16" aria-hidden="true"><path d="M6 4l4 4-4 4" /></svg>
      {/if}
    </span>
    <img src={iconFor(entry.name, entry.is_dir, open)} alt="" />{entry.name}
  </button>
  {#if open}
    <ul>
      {#if error && !entry.deleted}
        <li>{error}</li>
      {:else}
        {#each workspace.tree.children(entry) as child (child.path)}
          <TreeNode entry={child} {workspace} {onopen} depth={depth + 1} />
        {/each}
      {/if}
    </ul>
  {/if}
</li>

<style>
  li {
    list-style: none;
  }

  ul {
    margin: 0;
    padding: 0;
  }

  button {
    position: relative;
    display: flex;
    align-items: center;
    min-width: 100%;
    height: 26px;
    padding: 0 8px 0 calc(8px + var(--depth) * 20px);
    border: 0;
    border-radius: 4px;
    color: inherit;
    font: inherit;
    white-space: nowrap;
    background: none;
    cursor: default;
  }

  .ignored {
    color: var(--muted);
  }

  .added {
    color: var(--added);
  }

  .modified {
    color: var(--modified);
  }

  .deleted {
    color: var(--error);
  }

  button:hover {
    background: var(--hover);
  }

  button.active {
    background: var(--hover);
  }

  button.selected {
    background: var(--selection);
  }

  /* One indent guide per level, under the chevron of each folder above. */
  button::before {
    content: "";
    position: absolute;
    inset: 0 auto 0 15px;
    width: calc(var(--depth) * 20px);
    background: repeating-linear-gradient(to right, #ffffff14 0 1px, transparent 1px 20px);
  }

  .chevron {
    display: flex;
    flex: none;
    width: 16px;
    margin-right: 4px;
  }

  svg {
    width: 16px;
    height: 16px;
    fill: none;
    stroke: currentColor;
  }

  svg.open {
    transform: rotate(90deg);
  }

  img {
    width: 16px;
    height: 16px;
    margin-right: 8px;
  }

  .ignored img {
    opacity: 0.5;
  }
</style>
