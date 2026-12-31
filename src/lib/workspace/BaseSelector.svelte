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

  function choose(hash: string) {
    const commit = workspace.commits.find((commit) => commit.hash === hash);
    if (commit) workspace.chooseBase(commit);
  }
</script>

<select aria-label="Diff base" value={selected} onchange={(event) => choose(event.currentTarget.value)}>
  {#each workspace.commits as commit (commit.hash)}
    <option value={commit.hash}>{label(commit)}</option>
  {/each}
  {#if selected && !workspace.selectedBase}
    <option value={selected}>{selected.slice(0, 7)}</option>
  {/if}
</select>

<style>
  select {
    min-width: 0;
    max-width: 360px;
    appearance: none;
    padding: 0 14px 0 0;
    border: 0;
    border-radius: 0;
    color: inherit;
    font: inherit;
    text-overflow: ellipsis;
    /* The native arrows go with the native look; this chevron keeps it recognisable as a picker. */
    background: var(--chevron) no-repeat right center;
  }
</style>
