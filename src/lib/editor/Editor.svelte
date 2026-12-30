<script lang="ts">
  import { redo, undo } from "@codemirror/commands";
  import { EditorView } from "@codemirror/view";
  import { register } from "../keys/commands";
  import { terminals } from "../terminal/terminals.svelte";
  import { type Workspace, workspaces } from "../workspace/workspaces.svelte";

  let { workspace }: { workspace: Workspace } = $props();

  let host: HTMLDivElement;
  let view: EditorView | undefined;

  // One view for all of the workspace's tabs: every change is written back to its active tab's state.
  $effect(() => {
    view = new EditorView({
      parent: host,
      dispatchTransactions(transactions, view) {
        view.update(transactions);
        const { tabs } = workspace;
        if (tabs.activePath) tabs.update(tabs.activePath, view.state);
      },
    });
    return () => view?.destroy();
  });

  // Undo and redo go to the editor of the focused folder only.
  $effect(() => {
    if (workspaces.activeRoot !== workspace.root) return;
    const unregister = [
      register("edit.undo", () => view && undo(view)),
      register("edit.redo", () => view && redo(view)),
    ];
    return () => unregister.forEach((off) => off());
  });

  // Switching tabs swaps in that tab's whole state, so its undo history and cursor come back with it.
  $effect(() => {
    const state = workspace.tabs.active?.state;
    if (view && state && view.state !== state) {
      view.setState(state);
      view.focus();
    }
  });

  // Coming back from the terminals puts the cursor back in the editor.
  $effect(() => {
    if (!terminals.shown && workspace.tabs.active) view?.focus();
  });
</script>

<div bind:this={host} class={{ hidden: !workspace.tabs.active }}></div>

<style>
  div {
    min-height: 0;
  }

  .hidden {
    visibility: hidden;
  }
</style>
