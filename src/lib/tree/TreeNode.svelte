<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { iconFor } from "../icons/icons";
  import { folderStatus } from "../workspace/FolderPicker.svelte";
  import { drag, press } from "./drag.svelte";
  import { openMenu } from "./menu";
  import NameInput from "./NameInput.svelte";
  import TreeNode from "./TreeNode.svelte";
  import { dropDir } from "./tree.svelte";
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
  let row = $state<HTMLElement>();
  const renaming = $derived(workspace.tree.renaming === entry.path);
  /** The kind of entry being named inside this folder, if any. */
  const creating = $derived(workspace.tree.creating?.dir === entry.path ? workspace.tree.creating.kind : null);

  /** A drag over this folder's row, or over a file directly in it. */
  const dropping = $derived(entry.is_dir && drag.current?.workspace === workspace && drag.current.target === entry.path);

  const isCursor = $derived(workspace.tree.cursor === entry.path);
  $effect(() => {
    if (isCursor) row?.scrollIntoView({ block: "nearest", inline: "nearest" });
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
    // A double-click's second click renames, so it neither reopens the file nor toggles the folder back.
    if (event.detail >= 2) return workspace.tree.startRename(entry);
    workspace.tree.select(entry.path);
    if (entry.is_dir) workspace.tree.toggleOpen(entry.path);
    else onopen(entry.path);
  }

  function contextMenu(event: MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    workspace.tree.contextSelect(entry.path);
    openMenu(workspace, entry).catch((e) => (folderStatus.error = String(e)));
  }

  function rename(name: string | null) {
    folderStatus.error = "";
    workspace.tree.rename(name).catch((e) => (folderStatus.error = String(e)));
  }

  function create(name: string | null) {
    folderStatus.error = "";
    workspace.tree.create(name).then(
      (file) => file && onopen(file),
      (e) => (folderStatus.error = String(e)),
    );
  }
</script>

<li>
  <!-- An input can't live inside a button, so the row is a div while its name is edited. -->
  <svelte:element
    this={renaming ? "div" : "button"}
    bind:this={row}
    role={renaming ? undefined : "button"}
    class={[
      "row",
      change,
      {
        ignored: entry.ignored,
        active: entry.path === workspace.tabs.activePath,
        selected: workspace.tree.selected.has(entry.path),
        drop: dropping,
      },
    ]}
    style:--depth={depth}
    data-drop={dropDir(entry)}
    onpointerdown={renaming ? undefined : (event: PointerEvent) => press(event, workspace, entry)}
    onclick={renaming ? undefined : click}
    oncontextmenu={renaming ? undefined : contextMenu}
  >
    <span class="chevron">
      {#if entry.is_dir}
        <svg class={{ open }} viewBox="0 0 16 16" aria-hidden="true"><path d="M6 4l4 4-4 4" /></svg>
      {/if}
    </span>
    <img src={iconFor(entry.name, entry.is_dir, open)} alt="" draggable="false" />
    {#if renaming}
      <NameInput name={entry.name} keepExtension={!entry.is_dir} ondone={rename} />
    {:else}
      {entry.name}
    {/if}
  </svelte:element>
  {#if open}
    <ul>
      {#if creating}
        <li>
          <div class="row" style:--depth={depth + 1}>
            <span class="chevron"></span>
            <img src={iconFor("", creating === "dir", false)} alt="" />
            <NameInput name="" keepExtension={false} ondone={create} />
          </div>
        </li>
      {/if}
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

  .row {
    position: relative;
    display: flex;
    align-items: center;
    box-sizing: border-box;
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

  .row:hover {
    background: var(--hover);
  }

  .row.active {
    background: var(--hover);
  }

  .row.selected {
    background: var(--selection);
  }

  .row.drop {
    outline: 1px solid var(--accent);
    outline-offset: -1px;
  }

  /* One indent guide per level, under the chevron of each folder above. */
  .row::before {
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
