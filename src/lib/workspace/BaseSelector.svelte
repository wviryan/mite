<script lang="ts">
  import type { BaseCommit, Workspace } from "./workspaces.svelte";

  // The commit the folder's tree colors and gutter marks compare against.
  let { workspace }: { workspace: Workspace } = $props();

  const prefixes = { head: "HEAD · ", commit: "" };
  const label = (commit: BaseCommit) => `${prefixes[commit.kind]}${commit.short} ${commit.subject}`;
  // A pinned commit that fell off the list keeps its own entry, by hash.
  const selected = $derived(
    workspace.selectedBase?.hash ?? (workspace.base.kind === "commit" ? workspace.base.hash : undefined),
  );

  const shown = $derived(workspace.selectedBase ? label(workspace.selectedBase) : selected?.slice(0, 7));

  function choose(hash: string) {
    const commit = workspace.commits.find((commit) => commit.hash === hash);
    if (commit) workspace.chooseBase(commit);
  }
</script>

<!-- A select is as wide as its longest entry, which would push the bar's middle off centre; so the chosen
     entry's text is drawn here and the select lies invisibly on top. -->
<span class="picker">
  <span class="shown" aria-hidden="true">{shown}</span>
  <select aria-label="Diff base" value={selected} onchange={(event) => choose(event.currentTarget.value)}>
    {#each workspace.commits as commit (commit.hash)}
      <option value={commit.hash}>{label(commit)}</option>
    {/each}
    {#if selected && !workspace.selectedBase}
      <option value={selected}>{selected.slice(0, 7)}</option>
    {/if}
  </select>
</span>

<style>
  .picker {
    position: relative;
    min-width: 0;
    max-width: 360px;
    padding-right: 14px;
    /* The select draws nothing, so this chevron shows that the text is a picker. */
    background: var(--chevron) no-repeat right center;
  }

  .picker:focus-within {
    outline: 1px solid var(--accent);
  }

  .shown {
    display: block;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  select {
    position: absolute;
    inset: 0;
    width: 100%;
    opacity: 0;
  }
</style>
