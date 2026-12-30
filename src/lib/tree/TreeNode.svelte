<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { untrack } from "svelte";
  import TreeNode from "./TreeNode.svelte";
  import type { Entry } from "./entry";
  import type { Workspace } from "../workspace/workspaces.svelte";

  type Props = {
    entry: Entry;
    workspace: Workspace;
    onopen: (path: string) => void;
    expanded?: boolean;
    depth?: number;
  };
  let { entry, workspace, onopen, expanded = false, depth = 0 }: Props = $props();

  let open = $state(untrack(() => expanded));
  let listed = $state<Entry[]>([]);
  let error = $state<string | null>(null);

  // Lists the folder while open and again whenever it changes on disk; children keep their own open state.
  $effect(() => {
    if (!open || entry.deleted) return;
    workspace.dirVersion(entry.path);
    let current = true;
    invoke<Entry[]>("list_dir", { path: entry.path }).then(
      (entries) => current && ((listed = entries), (error = null)),
      (e) => current && (error = String(e)),
    );
    return () => (current = false);
  });

  // A deleted folder isn't on disk, so it holds only what git still knows about.
  const children = $derived.by(() => {
    const onDisk = entry.deleted ? [] : listed;
    // Folders first, then by name, like `list_dir`.
    const key = (child: Entry) => `${child.is_dir ? 0 : 1}${child.name.toLowerCase()}`;
    return [...onDisk, ...workspace.deletedIn(entry.path, onDisk)].sort((a, b) => (key(a) < key(b) ? -1 : 1));
  });

  const change = $derived(
    entry.deleted
      ? "deleted"
      : (workspace.changes.get(entry.path) ??
          (entry.is_dir && workspace.changedUnder(entry.path) ? "modified" : undefined)),
  );

  function click() {
    if (entry.is_dir) open = !open;
    else onopen(entry.path);
  }
</script>

<li>
  <button class={[change, { ignored: entry.ignored }]} style:padding-left="{8 + depth * 12}px" onclick={click}>
    <span>{entry.is_dir ? (open ? "▾" : "▸") : ""}</span>{entry.name}
  </button>
  {#if open}
    <ul>
      {#if error && !entry.deleted}
        <li>{error}</li>
      {:else}
        {#each children.filter((c) => workspace.showIgnored || !c.ignored) as child (child.path)}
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
    display: flex;
    min-width: 100%;
    padding: 2px 8px;
    border: 0;
    color: inherit;
    font: inherit;
    white-space: nowrap;
    background: none;
    cursor: default;
  }

  .ignored {
    color: #7a7a7a;
  }

  .added {
    color: #73c991;
  }

  .modified {
    color: #e2c08d;
  }

  .deleted {
    color: #f48771;
  }

  button:hover {
    background: #2a2d2e;
  }

  span {
    flex: none;
    width: 14px;
  }
</style>
