<script lang="ts">
  import { convertFileSrc } from "@tauri-apps/api/core";
  import { allowAsset } from "./api";
  import { editorStatus } from "./files.svelte";
  import type { Tab } from "./tabs.svelte";

  let { tab, element = $bindable() }: { tab: Tab; element?: HTMLElement } = $props();

  let src = $state<string>();
  let size = $state("");

  // Allowed here, not on open, so a renamed file's new path is allowed too. The version makes a changed file load anew.
  $effect(() => {
    const { path, version = 0 } = tab;
    let stale = false;
    allowAsset([path]).then(
      () => {
        if (!stale) src = `${convertFileSrc(path)}?v=${version}`;
      },
      (error) => (editorStatus.error = String(error)),
    );
    return () => (stale = true);
  });

  function measure(event: Event) {
    const image = event.currentTarget as HTMLImageElement;
    size = `${image.naturalWidth}×${image.naturalHeight}`;
  }
</script>

<div bind:this={element} class="media" tabindex="-1">
  <div class="stage">
    {#if src}
      <img {src} alt="" onload={measure} />
    {/if}
  </div>
  <footer>{size}</footer>
</div>

<style>
  .media {
    display: grid;
    grid-template-rows: minmax(0, 1fr) auto;
    min-height: 0;
    outline: none;
  }

  .stage {
    display: flex;
    align-items: center;
    justify-content: center;
    min-width: 0;
    min-height: 0;
    padding: 16px;
  }

  /* The checkerboard shows which parts are transparent. */
  img {
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
    background: repeating-conic-gradient(var(--panel) 0 25%, var(--control-border) 0 50%) 0 0 / 16px 16px;
  }

  footer {
    min-height: 1.5em;
    padding: 2px 8px;
    text-align: center;
    color: var(--dim);
  }
</style>
