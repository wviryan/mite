<script lang="ts">
  import { convertFileSrc } from "@tauri-apps/api/core";
  import { allowAsset, openPath, readFileSize } from "./api";
  import { editorStatus } from "./files.svelte";
  import type { Tab } from "./tabs.svelte";

  let { tab, element = $bindable() }: { tab: Tab; element?: HTMLElement } = $props();

  let src = $state<string>();
  let size = $state("");
  let bytes = $state<number>();
  let unplayable = $state(false);

  const fail = (error: unknown) => (editorStatus.error = String(error));

  // Allowed here, not on open, so a renamed file's new path is allowed too. The version makes a changed file load anew.
  $effect(() => {
    const { path, version = 0 } = tab;
    let stale = false;
    unplayable = false;
    if (tab.media === "binary") {
      readFileSize(path).then((read) => {
        if (!stale) bytes = read;
      }, fail);
    } else {
      allowAsset([path]).then(() => {
        if (!stale) src = `${convertFileSrc(path)}?v=${version}`;
      }, fail);
    }
    return () => (stale = true);
  });

  function measure(event: Event) {
    const image = event.currentTarget as HTMLImageElement;
    size = `${image.naturalWidth}×${image.naturalHeight}`;
  }
</script>

<div bind:this={element} class="media" tabindex="-1">
  <div class="stage">
    {#if tab.media === "binary" || unplayable}
      {#if unplayable}
        <p>Can't play this file</p>
      {:else if bytes !== undefined}
        <p>Binary file, {Math.ceil(bytes / 1024)} KB</p>
      {/if}
      <button onclick={() => openPath(tab.path).catch(fail)}>Open in default app</button>
    {:else if src && tab.media === "image"}
      <img {src} alt="" onload={measure} />
    {:else if src && tab.media === "audio"}
      <audio {src} controls onerror={() => (unplayable = true)}></audio>
    {:else if src && tab.media === "pdf"}
      <iframe {src} title={tab.path}></iframe>
    {:else if src}
      <!-- A local file comes without a caption track. -->
      <!-- svelte-ignore a11y_media_has_caption -->
      <video {src} controls onerror={() => (unplayable = true)}></video>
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
    flex-direction: column;
    gap: 8px;
    align-items: center;
    justify-content: center;
    min-width: 0;
    min-height: 0;
    padding: 16px;
  }

  iframe {
    align-self: stretch;
    flex: 1;
    border: none;
  }

  img,
  video {
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
  }

  /* The checkerboard shows which parts are transparent. */
  img {
    background: repeating-conic-gradient(var(--panel) 0 25%, var(--control-border) 0 50%) 0 0 / 16px 16px;
  }

  button {
    padding: 6px 16px;
    border: 1px solid var(--control-border);
    border-radius: 4px;
    color: inherit;
    background: var(--panel);
  }

  footer {
    min-height: 1.5em;
    padding: 2px 8px;
    text-align: center;
    color: var(--dim);
  }
</style>
