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
  import { segments } from "./search.svelte";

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

  function open(path: string, line: number) {
    workspace.terminals.shown = false;
    void openFile(workspace, path, line);
  }
</script>

<section>
  <div class="query">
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
  </div>

  <div class="query">
    <input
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
      {@const relative = file.path.slice(workspace.root.length + 1)}
      <h3 title={relative}>{relative}</h3>
      {#each file.lines as { line, text, ranges } (line)}
        <button class="line" onclick={() => open(file.path, line)}>
          {#each segments(text, ranges) as part}
            {#if part.match}<mark>{part.text}</mark>{:else}{part.text}{/if}
          {/each}
        </button>
      {/each}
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

  .query {
    display: flex;
    gap: 2px;
    padding: 6px 6px 0;
  }

  .query + .query {
    padding-bottom: 6px;
  }

  input {
    flex: 1;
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

  .all {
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

  h3 {
    margin: 0;
    padding: 4px 8px 2px;
    overflow: hidden;
    font-size: 14px;
    white-space: nowrap;
    text-overflow: ellipsis;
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
    color: #fff;
    background: #623315;
  }
</style>
