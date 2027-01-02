<script module lang="ts">
  import { register } from "../keys/commands";
  import { type Workspace, workspaces } from "../workspace/workspaces.svelte";

  register("search.toggle", () => {
    const workspace = workspaces.active;
    if (workspace) workspace.sidebar = workspace.sidebar === "search" ? "tree" : "search";
  });
</script>

<script lang="ts">
  import { openFile } from "../editor/files.svelte";
  import { type FileMatches, segments } from "./search.svelte";
  import { baseName, parentOf, relativeTo } from "../workspace/paths";

  let { workspace }: { workspace: Workspace } = $props();

  const search = $derived(workspace.search);
  const toggles = [
    { option: "case", label: "Aa", title: "Match case" },
    { option: "regex", label: ".*", title: "Regular expression" },
    { option: "word", label: "ab", title: "Whole word" },
  ] as const;

  let input: HTMLInputElement;
  let timer: ReturnType<typeof setTimeout> | undefined;

  // Mounted each time the panel is shown; the previous query comes back selected, ready to be replaced.
  $effect(() => input.select());

  function typed() {
    clearTimeout(timer);
    timer = setTimeout(() => void search.run(), 200);
  }

  function toggle(option: (typeof toggles)[number]["option"]) {
    search.options[option] = !search.options[option];
    clearTimeout(timer);
    void search.run();
  }

  function header(file: FileMatches) {
    const relative = relativeTo(file.path, workspace.root);
    return {
      relative,
      name: baseName(relative),
      folder: parentOf(relative),
      matches: file.lines.reduce((count, line) => count + line.ranges.length, 0),
    };
  }

  function open(path: string, line: number) {
    workspace.terminals.shown = false;
    void openFile(workspace, path, line);
  }
</script>

{#snippet chevron(open: boolean)}
  <svg class={{ open }} viewBox="0 0 16 16" aria-hidden="true"><path d="M6 4l4 4-4 4" /></svg>
{/snippet}

<section>
  <div class="query">
    <button
      class={["expand", { open: search.replaceShown }]}
      title="Toggle replace"
      aria-label="Toggle replace"
      aria-expanded={search.replaceShown}
      onclick={() => (search.replaceShown = !search.replaceShown)}
    >
      {@render chevron(search.replaceShown)}
    </button>
    <div class="mite-field">
      <input
        bind:this={input}
        bind:value={search.query}
        oninput={typed}
        placeholder="Search in files"
        aria-label="Search in files"
        spellcheck="false"
        autocomplete="off"
        autocapitalize="off"
      />
      {#each toggles as { option, label, title } (option)}
        <button {title} aria-label={title} aria-pressed={search.options[option]} onclick={() => toggle(option)}>
          {label}
        </button>
      {/each}
    </div>
    {#if search.replaceShown}
      <div class="mite-field">
        <input
          bind:value={search.replacement}
          placeholder="Replace with"
          aria-label="Replace with"
          spellcheck="false"
          autocomplete="off"
          autocapitalize="off"
        />
      </div>
      <button
        class="mite-icon replace-all"
        aria-label="Replace all"
        disabled={search.replacing || !search.summary?.matches || search.summary.truncated}
        title={search.summary?.truncated ? "Narrow the search to replace all: it stopped at the limit" : "Replace all"}
        onclick={() => void search.replaceAll(workspace.tabs)}
      ></button>
    {/if}
  </div>

  {#if search.error}
    <p class="error">{search.error}</p>
  {:else if search.summary}
    <p>
      {search.summary.matches} matches in {search.results.length} files{search.summary.truncated
        ? " (stopped at the limit)"
        : ""}
    </p>
  {:else if search.query}
    <p>Searching…</p>
  {/if}

  <div class="results">
    {#each search.results as file (file.path)}
      {const { relative, name, folder, matches } = $derived(header(file))}
      {const shown = $derived(!search.folded.has(file.path))}
      <div class="card">
        <button class="file" title={relative} aria-expanded={shown} onclick={() => search.fold(file.path)}>
          <span class="chevron">{@render chevron(shown)}</span>
          <span class="name">{name}</span>
          <span class="folder">{folder}</span>
          <span class="count">{matches}</span>
        </button>
        {#if shown}
          {#each file.lines as { line, text, ranges } (line)}
            <button class="line" onclick={() => open(file.path, line)}>
              {#each segments(text, ranges) as part, i (i)}
                {#if part.match}<mark>{part.text}</mark>{:else}{part.text}{/if}
              {/each}
            </button>
          {/each}
        {/if}
      </div>
    {/each}
  </div>
</section>

<style>
  section {
    display: flex;
    flex-direction: column;
    min-height: 0;
    font-size: 14px;
  }

  /* The replacement sits in the query's column, so both fields are as wide; Replace all goes beside it. */
  .query {
    display: grid;
    grid-template-columns: auto 1fr auto;
    gap: 4px;
    padding: 6px;
  }

  .query .mite-field {
    grid-column: 2;
    background: var(--panel);
  }

  /* As tall as both fields while replace is shown. */
  .expand {
    display: flex;
    align-items: center;
    grid-row: 1;
    padding: 0 1px;
    border: 0;
    border-radius: 4px;
    color: var(--dim);
    background: none;
    cursor: default;
  }

  .expand.open {
    grid-row: 1 / span 2;
  }

  .expand:hover {
    background: var(--hover);
  }

  .replace-all {
    grid-column: 3;
    grid-row: 2;
  }

  svg {
    display: block;
    width: 16px;
    height: 16px;
    fill: none;
    stroke: currentColor;
  }

  svg.open {
    transform: rotate(90deg);
  }

  p {
    margin: 0;
    padding: 0 8px 4px;
    font-size: 12px;
    color: var(--dim);
  }

  .error {
    color: var(--error);
    white-space: pre-wrap;
  }

  .results {
    flex: 1;
    overflow: auto;
  }

  .results button {
    border: 1px solid transparent;
    border-radius: 4px;
    color: inherit;
    font: inherit;
    background: none;
    cursor: default;
  }

  .card {
    margin: 0 6px 6px;
    padding-bottom: 2px;
    overflow: hidden;
    border: 1px solid var(--control-border);
    border-radius: 6px;
    background: var(--bg);
  }

  .file {
    display: flex;
    align-items: baseline;
    gap: 6px;
    width: calc(100% - 8px);
    margin: 4px 4px 2px;
    padding: 2px 6px;
    border: 0;
    background: var(--panel);
    text-align: left;
    white-space: nowrap;
  }

  .file:hover,
  .line:hover {
    background: var(--selection);
  }

  .chevron {
    flex: none;
    align-self: center;
    color: var(--dim);
  }

  .chevron svg {
    width: 14px;
    height: 14px;
  }

  .name,
  .folder {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .name {
    font-weight: 600;
  }

  /* Takes only the room the name leaves, so it is cut off first. */
  .folder {
    flex: 1;
    font-size: 12px;
    color: var(--dim);
  }

  .count {
    flex: none;
    font-size: 12px;
    color: var(--dim);
  }

  .line {
    display: block;
    font-family: var(--mono);
    width: 100%;
    padding: 1px 8px 1px 20px;
    overflow: hidden;
    border: 0;
    color: var(--dim);
    text-align: left;
    white-space: pre;
    text-overflow: ellipsis;
  }

  mark {
    color: var(--text);
    background: transparent;
    outline: 1px solid var(--find-match);
  }
</style>
