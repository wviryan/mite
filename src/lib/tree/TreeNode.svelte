<script lang="ts">
  import { iconFor } from "../icons/icons";
  import { workspaceStatus } from "../workspace/workspaces.svelte";
  import { drag, press } from "./drag.svelte";
  import { openMenu } from "./menu";
  import NameInput from "./NameInput.svelte";
  import { dropDir, type Row } from "./tree.svelte";
  import type { Workspace } from "../workspace/workspaces.svelte";

  type Props = {
    line: Row;
    /** How far, in px, below the tree's first row this one sits. */
    top: number;
    workspace: Workspace;
    onopen: (path: string, preview?: boolean) => void;
  };
  let { line, top, workspace, onopen }: Props = $props();

  const entry = $derived(line.entry);
  const depth = $derived(line.depth);
  const open = $derived(workspace.tree.open.has(entry.path));
  let row = $state<HTMLElement>();
  const renaming = $derived(workspace.tree.renaming === entry.path);

  /** A drag over this folder's row, or over a file directly in it. */
  const dropping = $derived(
    entry.is_dir && drag.current?.workspace === workspace && drag.current.target === entry.path,
  );

  const isCursor = $derived(workspace.tree.cursor === entry.path);
  $effect(() => {
    if (isCursor) row?.scrollIntoView({ block: "nearest", inline: "nearest" });
  });

  const change = $derived(
    entry.deleted
      ? "deleted"
      : (workspace.git.changeOf(entry.path) ??
          (entry.is_dir && workspace.git.changedUnder(entry.path) ? "modified" : undefined)),
  );

  function click(event: MouseEvent) {
    if (event.shiftKey) return workspace.tree.extendTo(entry.path);
    if (event.metaKey) return workspace.tree.toggle(entry.path);
    // A double-click's second click renames, so it neither reopens the file nor toggles the folder back.
    if (event.detail >= 2) return workspace.tree.startRename(entry);
    workspace.tree.select(entry.path);
    if (entry.is_dir) workspace.tree.toggleOpen(entry.path);
    else onopen(entry.path, true);
  }

  function contextMenu(event: MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    workspace.tree.contextSelect(entry.path);
    openMenu(workspace, entry).catch((e) => (workspaceStatus.error = String(e)));
  }

  function rename(name: string | null) {
    workspaceStatus.error = "";
    workspace.tree.rename(name).catch((e) => (workspaceStatus.error = String(e)));
  }

  function create(name: string | null) {
    workspaceStatus.error = "";
    workspace.tree.create(name).then(
      (file) => file && onopen(file),
      (e) => (workspaceStatus.error = String(e)),
    );
  }
</script>

<li style:top="{top}px">
  {#if line.kind === "new"}
    <div class="row" style:--depth={depth}>
      <span class="chevron"></span>
      <img src={iconFor("", workspace.tree.creating?.kind === "dir", false)} alt="" />
      <NameInput name="" keepExtension={false} ondone={create} />
    </div>
  {:else if line.kind === "error"}
    <div class="row" style:--depth={depth}>{workspace.tree.errors.get(entry.path)}</div>
  {:else}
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
        {#if change && !entry.is_dir}
          <span class="letter">{change[0].toUpperCase()}</span>
        {/if}
      {/if}
    </svelte:element>
  {/if}
</li>

<style>
  /* Placed by index, as only the rows near the view exist. The 4px is the list's top padding. */
  li {
    position: absolute;
    top: 0;
    right: 0;
    left: 0;
    margin-top: 4px;
    list-style: none;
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
    background: repeating-linear-gradient(to right, var(--guide) 0 1px, transparent 1px 20px);
  }

  .letter {
    flex: none;
    padding-left: 8px;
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
