<script lang="ts">
  import { EditorView } from "@codemirror/view";
  import { tabs } from "./files.svelte";

  let host: HTMLDivElement;
  let view: EditorView | undefined;

  // One view for all tabs: every change is written back to the active tab's state.
  $effect(() => {
    view = new EditorView({
      parent: host,
      dispatchTransactions(transactions, view) {
        view.update(transactions);
        if (tabs.activePath) tabs.update(tabs.activePath, view.state);
      },
    });
    return () => view?.destroy();
  });

  // Switching tabs swaps in that tab's whole state, so its undo history and cursor come back with it.
  $effect(() => {
    const state = tabs.active?.state;
    if (view && state && view.state !== state) {
      view.setState(state);
      view.focus();
    }
  });
</script>

<div bind:this={host} class={{ hidden: !tabs.active }}></div>

<style>
  div {
    min-height: 0;
  }

  .hidden {
    visibility: hidden;
  }
</style>
