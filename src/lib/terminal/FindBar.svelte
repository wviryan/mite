<script lang="ts">
  import { SearchQuery } from "@codemirror/search";
  import type { SearchAddon } from "@xterm/addon-search";
  import { untrack } from "svelte";
  import { countLabel } from "../editor/findPanel";
  import type { Find } from "./find.svelte";

  let { search, finder, onclose }: { search: SearchAddon; finder: Find; onclose: () => void } = $props();

  let input: HTMLInputElement;
  let query = $state("");
  let caseSensitive = $state(false);
  let regex = $state(false);
  let wholeWord = $state(false);
  let results = $state({ resultIndex: -1, resultCount: 0 });

  $effect(() => {
    const listener = untrack(() => search).onDidChangeResults((changed) => (results = changed));
    return () => listener.dispose();
  });

  // Takes the keyboard when asked to, looking for the request's text if it has one.
  $effect(() => {
    const { text } = finder.request;
    // `find` reads the options, and changing those must not take the keyboard again.
    untrack(() => {
      if (text) {
        query = input.value = text;
        find();
      }
      input.select();
    });
  });

  /** Selects the next match up the scrollback, where the older output is, or down it. An unfinished regular
   * expression matches nothing. */
  function find(down = false) {
    const css = getComputedStyle(document.documentElement);
    const color = (name: string) => css.getPropertyValue(name).trim();
    const term = !regex || new SearchQuery({ search: query, regexp: true }).valid ? query : "";
    search[down ? "findNext" : "findPrevious"](term, {
      caseSensitive,
      regex,
      wholeWord,
      // The current match is the terminal's selection too, which fills it.
      decorations: {
        matchBorder: color("--find-match"),
        activeMatchBorder: color("--find-current-outline"),
        matchOverviewRuler: color("--find-match"),
        activeMatchColorOverviewRuler: color("--find-current-outline"),
      },
    });
  }

  function keydown(event: KeyboardEvent) {
    const again = event.metaKey && event.code === "KeyG";
    if (event.key === "Escape") onclose();
    else if (again || (event.key === "Enter" && !event.isComposing && event.target === input)) find(event.shiftKey);
    else return;
    event.preventDefault();
  }

  const count = $derived(
    countLabel(
      query,
      results.resultIndex < 0 ? null : results.resultIndex + 1,
      Math.min(results.resultCount, 1000),
      results.resultCount > 1000,
    ),
  );
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="mite-find" onkeydown={keydown}>
  <div class="row">
    <div class="mite-field">
      <input
        bind:this={input}
        value={query}
        oninput={() => {
          query = input.value;
          find();
        }}
        placeholder="Find"
        aria-label="Find"
        spellcheck="false"
        autocomplete="off"
        autocapitalize="off"
      />
      {#snippet toggle(title: string, label: string, pressed: boolean, flip: () => void)}
        <button
          type="button"
          {title}
          aria-label={title}
          aria-pressed={pressed}
          onclick={() => {
            flip();
            find();
          }}
        >
          {label}
        </button>
      {/snippet}
      {@render toggle("Match case", "Aa", caseSensitive, () => (caseSensitive = !caseSensitive))}
      {@render toggle("Regular expression", ".*", regex, () => (regex = !regex))}
      {@render toggle("Whole word", "ab", wholeWord, () => (wholeWord = !wholeWord))}
    </div>
    <span class="count">{count}</span>
    <button type="button" title="Previous match" aria-label="Previous match" onclick={() => find()}>↑</button>
    <button type="button" title="Next match" aria-label="Next match" onclick={() => find(true)}>↓</button>
    <button type="button" title="Close" aria-label="Close" onclick={onclose}>×</button>
  </div>
</div>

<style>
  .mite-find {
    border-top: 1px solid var(--control-border);
    background: var(--panel);
  }
</style>
