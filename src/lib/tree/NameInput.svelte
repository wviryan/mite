<script lang="ts">
  import { onDestroy, onMount } from "svelte";

  type Props = {
    name: string;
    /** Leaves the extension out of the initial selection, so typing replaces only the stem. */
    keepExtension: boolean;
    /** Called once: with the typed name, or null when the edit is cancelled. */
    ondone: (name: string | null) => void;
  };
  let { name, keepExtension, ondone }: Props = $props();

  let input: HTMLInputElement;
  let done = false;

  function finish(value: string | null) {
    if (done) return;
    done = true;
    ondone(value);
  }

  function keydown(event: KeyboardEvent) {
    if (event.key !== "Enter" && event.key !== "Escape") return;
    event.preventDefault();
    finish(event.key === "Enter" ? input.value : null);
    // Back to the tree, so the arrow keys carry on from this row.
    input.closest("nav")?.focus({ preventScroll: true });
  }

  onMount(() => {
    input.focus();
    const dot = keepExtension ? name.lastIndexOf(".") : -1;
    input.setSelectionRange(0, dot > 0 ? dot : name.length);
  });
  // A row removed mid-edit (deleted on disk) may get no blur.
  onDestroy(() => finish(null));
</script>

<input
  bind:this={input}
  value={name}
  aria-label="Name"
  spellcheck="false"
  autocomplete="off"
  autocapitalize="off"
  onkeydown={keydown}
  onblur={() => finish(input.value)}
/>

<style>
  input {
    flex: 1;
    /* No width of its own, so it never widens the tree. */
    width: 0;
    min-width: 80px;
    padding: 0 4px;
    border: 1px solid var(--accent);
    border-radius: 3px;
    outline: none;
    color: inherit;
    font: inherit;
    background: var(--bg);
    -webkit-user-select: text;
    user-select: text;
  }
</style>
