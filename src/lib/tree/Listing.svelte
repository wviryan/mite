<script lang="ts">
  import { onDestroy } from "svelte";
  import { listDir } from "./api";
  import type { Workspace } from "../workspace/workspaces.svelte";

  let { workspace, path }: { workspace: Workspace; path: string } = $props();

  // Lists the open folder and again whenever it changes on disk, whether or not its row is scrolled into view.
  $effect(() => {
    workspace.dirVersion(path);
    const { listings, errors } = workspace.tree;
    let current = true;
    listDir(path).then(
      (entries) => current && (listings.set(path, entries), errors.delete(path)),
      (e) => current && (listings.delete(path), errors.set(path, String(e))),
    );
    return () => (current = false);
  });
  onDestroy(() => workspace.tree.errors.delete(path));
</script>
