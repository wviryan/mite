<script lang="ts">
  import { Channel } from "@tauri-apps/api/core";
  import { untrack } from "svelte";
  import { reloadChanged } from "../editor/files.svelte";
  import { settings } from "../settings/settings.svelte";
  import { affectsGit, keepWatched } from "./api";
  import { startWatch } from "./watch";
  import { refreshBranch, type Workspace, workspaces, workspaceStatus } from "./workspaces.svelte";

  let { workspace }: { workspace: Workspace } = $props();

  // The offered bases follow HEAD; another pick or commit diff mode makes the colors outdated.
  const head = $derived(workspace.git.branch?.head);
  const base = $derived(workspace.git.base);
  const commitDiff = $derived(settings["git.commitDiff"]);
  $effect(() => {
    void head;
    untrack(() => workspace.git.refreshCommits()).catch(
      (error) => (workspaceStatus.error = `Commits of ${workspace.root}: ${error}`),
    );
  });
  $effect(() => {
    void base;
    void commitDiff;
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
    if (watchId !== undefined) keepWatched(watchId, workspace.shownPaths);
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
      // Builds writing into ignored folders must not rerun git; a failed check reruns it.
      affectsGit(watched.root, paths)
        .catch((error) => {
          workspaceStatus.error = `Changes of ${watched.root}: ${error}`;
          return true;
        })
        .then((affected) => {
          if (affected) watched.git.changesStale = true;
        });
    };
    watchId = undefined;
    return startWatch(
      watched.root,
      onChange,
      (id) => (watchId = id),
      (error) => (workspaceStatus.error = `Watching ${watched.root}: ${error}`),
    );
  });
</script>
