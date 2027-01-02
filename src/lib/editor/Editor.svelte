<script lang="ts">
  import { redo, undo } from "@codemirror/commands";
  import { EditorView } from "@codemirror/view";
  import { untrack } from "svelte";
  import { register } from "../keys/commands";
  import { screen } from "../settings/settings.svelte";
  import { refreshBases } from "./files.svelte";
  import MarkdownView from "./MarkdownView.svelte";
  import { isSvg } from "./media";
  import MediaView from "./MediaView.svelte";
  import type { Tab } from "./tabs.svelte";
  import { type Workspace, workspaces } from "../workspace/workspaces.svelte";

  let { workspace }: { workspace: Workspace } = $props();

  let host: HTMLDivElement;
  let view: EditorView | undefined;
  let page = $state<HTMLElement>();

  // The reading and media views cover the editor, which stays mounted so its scroll position and cursor come back.
  const reading = $derived(workspace.tabs.active?.reading ? workspace.tabs.active : undefined);
  const media = $derived(workspace.tabs.active?.media ? workspace.tabs.active : undefined);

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

  // A commit, branch switch, new diff base or commit diff mode changes what the gutter marks compare against.
  const head = $derived(workspace.git.branch?.head);
  const baseRev = $derived(workspace.git.baseRev);
  const commitAlone = $derived(workspace.git.commitAlone);
  $effect(() => {
    void head;
    void baseRev;
    void commitAlone;
    untrack(() => void refreshBases(workspace));
  });

  // Undo and redo go to the editor of the focused folder, and only while it has keyboard focus: anywhere else the
  // command declines, so the key reaches the focused field or terminal.
  $effect(() => {
    if (workspaces.activeRoot !== workspace.root) return;
    // Handled even with nothing left to undo, so the native undo doesn't move on to another field's typing.
    const whenFocused = (command: typeof undo) => () => {
      if (!view?.hasFocus || screen.shown) return false;
      command(view);
    };
    const toggleReading = () => !workspace.terminals.shown && !screen.shown && workspace.tabs.toggleReading();
    const unregister = [
      register("edit.undo", whenFocused(undo)),
      register("edit.redo", whenFocused(redo)),
      register("markdown.toggle", toggleReading),
    ];
    return () => unregister.forEach((off) => off());
  });

  // Switching tabs swaps in that tab's whole state, so its undo history and cursor come back with it.
  // A new state for the shown tab (reloaded from disk) keeps the scroll position and leaves focus where it is.
  let shown: Tab | undefined;
  $effect(() => {
    const tab = workspace.tabs.active;
    if (!view || !tab || view.state === tab.state) return;
    if (tab === shown) {
      const scroll = view.scrollSnapshot();
      view.setState(tab.state);
      view.dispatch({ effects: scroll });
    } else {
      shown = tab;
      view.setState(tab.state);
      view.focus();
    }
    if (tab.reveal) {
      tab.reveal = false;
      view.dispatch({ effects: EditorView.scrollIntoView(view.state.selection.main.head, { y: "center" }) });
      view.focus();
    }
  });

  // Whether this folder's editor pane is the one on screen.
  const onScreen = $derived(workspaces.activeRoot === workspace.root && !workspace.terminals.shown && !screen.shown);

  // Coming back from the terminals or the settings, or to this folder, puts the focus back in the editor or the view over it.
  // Only whether a tab is shown matters here, so renaming its file leaves focus in the tree.
  const hasTab = $derived(workspace.tabs.active !== undefined);
  $effect(() => {
    if (onScreen && hasTab) (reading || media ? page : view)?.focus();
  });
</script>

<div bind:this={host} class={["host", { hidden: !workspace.tabs.active || reading || media }]}></div>
{#if reading && isSvg(reading.path)}
  <!-- Rendered from the current text, so unsaved edits show; an <img> never runs the SVG's scripts. -->
  {#key reading}
    <MediaView
      tab={reading}
      image={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(reading.state.doc.toString())}`}
      active={onScreen}
      bind:element={page}
    />
  {/key}
{:else if reading}
  <!-- Keyed by tab, not path, so renaming the file leaves focus in the tree. -->
  {#key reading}
    <MarkdownView text={reading.state.doc.toString()} path={reading.path} root={workspace.root} bind:element={page} />
  {/key}
{:else if media}
  {#key media}
    <MediaView tab={media} active={onScreen} bind:element={page} />
  {/key}
{/if}

<style>
  /* Each takes the area under the tab bar. */
  .host,
  :global(.editor > .media),
  :global(.editor > article) {
    grid-area: 2 / 1;
  }

  .host {
    min-height: 0;
  }

  .hidden {
    visibility: hidden;
  }
</style>
