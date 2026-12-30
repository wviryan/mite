<script lang="ts">
  import type { BranchInfo } from "./workspaces.svelte";

  // A detached HEAD shows its commit.
  let { info }: { info: BranchInfo } = $props();
</script>

<span>{info.branch ?? info.head}</span>
