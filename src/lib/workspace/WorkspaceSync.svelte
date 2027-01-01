<script lang="ts">
  import { Channel, invoke } from "@tauri-apps/api/core";
  import { untrack } from "svelte";
  import { reloadChanged } from "../editor/files.svelte";
  import { refreshBranch, type Workspace, workspaces, workspaceStatus } from "./workspaces.svelte";

  let { workspace }: { workspace: Workspace } = $props();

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

  // Watches the folder while this component is mounted, i.e. while the folder is open; changes refresh the tree,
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
