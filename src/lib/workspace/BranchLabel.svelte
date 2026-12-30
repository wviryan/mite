<script lang="ts">
  import type { BranchInfo } from "./workspaces.svelte";

  // "branch ← parent"; a detached HEAD shows its commit, a guessed parent is italic with a "?".
  let { info }: { info: BranchInfo } = $props();
</script>

<span title={info.guessed && info.parent ? "Parent branch guessed from the nearest merge base" : undefined}>
  {info.branch ?? info.head}{#if info.parent}{" ← "}{#if info.guessed}<i>{info.parent}?</i>{:else}{info.parent}{/if}{/if}
</span>
