<script lang="ts">
  import type { BaseCommit, Workspace } from "./workspaces.svelte";

  // The commit the folder's tree colors and gutter marks compare against.
  let { workspace }: { workspace: Workspace } = $props();

  const prefixes = { head: "HEAD · ", fork: "Fork point · ", commit: "" };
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
    width: 100%;
    font: inherit;
  }
</style>
