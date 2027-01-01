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
    const relative = file.path.slice(workspace.root.length + 1);
    const slash = relative.lastIndexOf("/");
    return {
      relative,
      name: relative.slice(slash + 1),
      folder: relative.slice(0, Math.max(slash, 0)),
      matches: file.lines.reduce((count, line) => count + line.ranges.length, 0),
    };
  }

  function open(path: string, line: number) {
    workspace.terminals.shown = false;
    void openFile(workspace, path, line);
  }
</script>

<section>
  <div class="query">
    <button
      class="expand"
      title="Toggle replace"
      aria-expanded={search.replaceShown}
      onclick={() => (search.replaceShown = !search.replaceShown)}
    >
      {search.replaceShown ? "▾" : "▸"}
    </button>
    <input
      bind:this={input}
      bind:value={search.query}
      oninput={typed}
      placeholder="Search in files"
      spellcheck="false"
      autocomplete="off"
      autocapitalize="off"
    />
    {#each toggles as { option, label, title } (option)}
      <button {title} aria-pressed={search.options[option]} onclick={() => toggle(option)}>{label}</button>
    {/each}
    {#if search.replaceShown}
      <input
        class="replacement"
        bind:value={search.replacement}
        placeholder="Replace with"
        spellcheck="false"
        autocomplete="off"
        autocapitalize="off"
      />
      <button
        class="all"
        disabled={search.replacing || !search.summary?.matches || search.summary.truncated}
        title={search.summary?.truncated ? "Narrow the search to replace all: it stopped at the limit" : undefined}
        onclick={() => void search.replaceAll(workspace.tabs)}
      >
        Replace all
      </button>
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
          <span class="chevron">{shown ? "▾" : "▸"}</span>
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

  /* The replacement sits in the query's column, so both fields are as wide. */
  .query {
    display: grid;
    grid-template-columns: auto 1fr repeat(3, auto);
    gap: 4px 2px;
    padding: 6px;
  }

  input {
    min-width: 0;
    padding: 4px 6px;
    border: 1px solid var(--control-border);
    border-radius: 4px;
    color: inherit;
    font: inherit;
    background: var(--panel);
    outline: none;
  }

  button {
    border: 1px solid transparent;
    border-radius: 4px;
    color: inherit;
    font: inherit;
    background: none;
    cursor: default;
  }

  .expand {
    padding: 0 2px;
    color: var(--dim);
  }

  .replacement,
  .all {
    grid-column: 2;
  }

  /* Below the field and apart from it, so a click meant for the field can't hit it. */
  .all {
    justify-self: end;
    margin-top: 2px;
    border-color: var(--control-border);
  }

  .all:disabled {
    color: var(--muted);
  }

  button[aria-pressed="true"] {
    border-color: var(--accent);
    background: var(--selection);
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
    width: 10px;
    color: var(--dim);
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
