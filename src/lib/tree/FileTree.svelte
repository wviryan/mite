<script module lang="ts">
  import { openFile, reloadChanged } from "../editor/files.svelte";
  import { register } from "../keys/commands";
  import { type Workspace, workspaces, workspaceStatus } from "../workspace/workspaces.svelte";

  register("tree.toggleIgnored", () => {
    const workspace = workspaces.active;
    if (workspace) workspace.showIgnored = !workspace.showIgnored;
  });

  /** Names a new file or folder in the focused folder's tree, from anywhere in the app. */
  function newEntry(kind: "file" | "dir") {
    const workspace = workspaces.active;
    if (!workspace) return;
    workspace.sidebar = "tree";
    workspace.tree.startCreate(kind);
  }

  register("tree.newFile", () => newEntry("file"));
  register("tree.newFolder", () => newEntry("dir"));

  /** A shortcut that only applies while the focused folder's tree has keyboard focus. */
  function registerInTree(id: string, run: (workspace: Workspace) => void) {
    register(id, () => {
      const workspace = workspaces.active;
      const tree = workspace?.tree;
      if (!workspace || !tree?.focused || tree.renaming || tree.creating) return false;
      run(workspace);
    });
  }

  /** Opens a file in the editor; opens or closes a folder. */
  function openRow(workspace: Workspace) {
    const row = workspace.tree.cursorRow();
    if (row?.is_dir) workspace.tree.toggleOpen(row.path);
    else if (row) openFile(workspace, row.path);
  }

  registerInTree("tree.up", ({ tree }) => tree.move(-1));
  registerInTree("tree.down", ({ tree }) => tree.move(1));
  registerInTree("tree.collapse", ({ tree }) => tree.collapse());
  registerInTree("tree.expand", ({ tree }) => tree.expand());
  registerInTree("tree.extendUp", ({ tree }) => tree.move(-1, true));
  registerInTree("tree.extendDown", ({ tree }) => tree.move(1, true));
  registerInTree("tree.open", openRow);
  registerInTree("tree.openFinder", openRow);
  registerInTree("tree.rename", ({ tree }) => {
    const row = tree.cursorRow();
    if (row) tree.startRename(row);
  });
  registerInTree("tree.trash", ({ tree }) => {
    tree.trash().catch((error) => (workspaceStatus.error = String(error)));
  });

  /** Rereads the folder's branch label, showing a git failure in the status line. */
  export function refreshBranch(workspace: Workspace) {
    workspace.git.refreshBranch().catch((error) => (workspaceStatus.error = `Branch of ${workspace.root}: ${error}`));
  }
</script>

<script lang="ts">
  import { Channel, invoke } from "@tauri-apps/api/core";
  import { untrack } from "svelte";
  import { drag, dragLabel } from "./drag.svelte";
  import Listing from "./Listing.svelte";
  import { openMenu } from "./menu";
  import { renderedRows, rowHeight } from "./scroll";
  import TreeNode from "./TreeNode.svelte";

  let { workspace }: { workspace: Workspace } = $props();
  let nav: HTMLElement;
  let scrollTop = $state(0);
  let height = $state(0);

  // A tree hidden and shown again may have lost its scroll position without an event.
  $effect(() => {
    void height;
    scrollTop = nav.scrollTop;
  });

  const rows = $derived(workspace.tree.rows);
  // Rendered wherever they are: the cursor row scrolls itself into view, and a name input keeps what was typed.
  const pinned = $derived.by(() => {
    const { cursor, renaming } = workspace.tree;
    return [
      rows.findIndex((row) => !row.kind && row.entry.path === cursor),
      rows.findIndex((row) => !row.kind && row.entry.path === renaming),
      rows.findIndex((row) => row.kind === "new"),
    ];
  });
  const rendered = $derived(renderedRows(rows.length, scrollTop, height, pinned));

  const openDirs = $derived(
    rows
      .filter(({ kind, entry }) => !kind && entry.is_dir && !entry.deleted && workspace.tree.open.has(entry.path))
      .map((row) => row.entry.path),
  );

  const canvas = document.createElement("canvas").getContext("2d")!;
  // `nav` is only there once mounted, and isn't state: a $derived can't read its font.
  // eslint-disable-next-line svelte/prefer-writable-derived
  let font = $state("");
  $effect(() => {
    font = getComputedStyle(nav).font;
  });

  /** The widest line, measured by its text: it alone sizes the list, rendered or not. */
  const widest = $derived.by(() => {
    canvas.font = font;
    let best = { width: 0, depth: 0, text: "" };
    for (const { entry, depth, kind } of rows) {
      const text = kind === "error" ? (workspace.tree.errors.get(entry.path) ?? "") : kind ? "" : entry.name;
      const width = depth * 20 + canvas.measureText(text).width;
      if (width > best.width) best = { width, depth, text };
    }
    return best;
  });

  /** The empty area's menu creates in the root, so nothing stays selected. Rows open their own menu; a name
   *  being edited keeps the text menu. */
  function contextMenu(event: MouseEvent) {
    if (event.target instanceof HTMLInputElement) return;
    event.preventDefault();
    workspace.tree.selected.clear();
    openMenu(workspace, null).catch((error) => (workspaceStatus.error = String(error)));
  }

  // The offered bases follow HEAD; a base that moved makes the colors outdated.
  const head = $derived(workspace.git.branch?.head);
  const baseRev = $derived(workspace.git.baseRev);
  $effect(() => {
    void head;
    untrack(() => workspace.git.refreshCommits()).catch(
      (error) => (workspaceStatus.error = `Commits of ${workspace.root}: ${error}`),
    );
  });
  $effect(() => {
    void baseRev;
    workspace.git.changesStale = true;
  });

  // Git status runs only for the focused folder; a hidden one catches up when focused.
  $effect(() => {
    if (workspaces.activeRoot !== workspace.root || !workspace.git.changesStale) return;
    workspace.git.changesStale = false;
    workspace.git.refreshChanges().catch((error) => (workspaceStatus.error = `Changes of ${workspace.root}: ${error}`));
  });

  let watchId = $state<number>();

  // The watcher skips build output, except what is on screen here.
  $effect(() => {
    if (watchId !== undefined) invoke("keep_watched", { id: watchId, paths: workspace.shownPaths });
  });

  // Watches the folder while its tree is mounted, i.e. while the folder is open; changes refresh the tree,
  // open tabs, the branch label and the git colors.
  $effect(() => {
    const watched = workspace;
    refreshBranch(watched);
    const onChange = new Channel<string[]>();
    onChange.onmessage = (paths) => {
      watched.changed(paths);
      reloadChanged(watched, paths);
      refreshBranch(watched);
      watched.git.changesStale = true;
    };
    let id: number | undefined;
    let closed = false;
    watchId = undefined;
    invoke<number>("watch", { path: watched.root, onChange })
      .then((started) => {
        id = started;
        if (closed) invoke("unwatch", { id });
        else watchId = id;
      })
      .catch((error) => (workspaceStatus.error = `Watching ${watched.root}: ${error}`));
    return () => {
      closed = true;
      if (id !== undefined) invoke("unwatch", { id });
    };
  });
</script>

<!-- WebKit doesn't focus a clicked button, so a click on a row focuses the tree itself. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<nav
  tabindex="0"
  bind:this={nav}
  data-tree={workspace.root}
  bind:clientHeight={height}
  onscroll={() => (scrollTop = nav.scrollTop)}
  onclickcapture={(event) => {
    if (!(event.target instanceof HTMLInputElement)) nav.focus({ preventScroll: true });
  }}
  oncontextmenu={contextMenu}
  onfocusin={() => (workspace.tree.focused = true)}
  onfocusout={() => (workspace.tree.focused = false)}
>
  {#each openDirs as path (path)}
    <Listing {workspace} {path} />
  {/each}
  <ul style:height="{rows.length * rowHeight}px">
    <!-- 60px: a row's padding, chevron and icon. -->
    <li class="sizer" aria-hidden="true" style:padding-left="{60 + widest.depth * 20}px">{widest.text}</li>
    {#each rendered as index (rows[index].kind ? `${rows[index].kind}:${rows[index].entry.path}` : rows[index].entry.path)}
      <TreeNode
        line={rows[index]}
        top={index * rowHeight}
        {workspace}
        onopen={(path, preview) => openFile(workspace, path, undefined, preview)}
      />
    {/each}
  </ul>
  {#if drag.current?.workspace === workspace}
    <div class="drag-label" style:left="{drag.current.x + 12}px" style:top="{drag.current.y + 8}px">
      {dragLabel(drag.current)}
    </div>
  {/if}
</nav>

<style>
  nav {
    overflow: auto;
    color: var(--dim);
    font-size: 14px;
    user-select: none;
  }

  /* The selected rows show where the keys go; a ring around the whole sidebar adds nothing. */
  nav:focus {
    outline: none;
  }

  /* Follows the pointer; it lets hit-testing see the row under it. */
  .drag-label {
    position: fixed;
    z-index: 10;
    padding: 2px 8px;
    border: 1px solid var(--border);
    border-radius: 4px;
    color: var(--text);
    background: var(--panel);
    white-space: nowrap;
    pointer-events: none;
  }

  /* As wide as the longest row, so deeply nested names can be scrolled to. */
  ul {
    position: relative;
    min-width: max-content;
    margin: 0;
    padding: 4px 0;
  }

  .sizer {
    height: 0;
    overflow: hidden;
    visibility: hidden;
    white-space: nowrap;
  }
</style>
