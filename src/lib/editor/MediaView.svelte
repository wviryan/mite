<script lang="ts">
  import { convertFileSrc } from "@tauri-apps/api/core";
  import { tick } from "svelte";
  import { register } from "../keys/commands";
  import { allowAsset, checkIsPdf, openPath, readFileSize } from "./api";
  import { editorStatus } from "./files.svelte";
  import { pinchZoom, zoomStep } from "./media";
  import type { Tab } from "./tabs.svelte";

  /**
   * `image`, when given, is shown in place of the tab's file: an SVG tab's own text as a data URL. `active` says this
   * view's folder is the one shown, so the zoom commands are its to take.
   */
  let {
    tab,
    image,
    active,
    element = $bindable(),
  }: { tab: Tab; image?: string; active: boolean; element?: HTMLElement } = $props();

  let loaded = $state<string>();
  const src = $derived(image ?? loaded);
  const kind = $derived(image ? "image" : tab.media);
  let natural = $state<{ width: number; height: number }>();
  let img = $state<HTMLImageElement>();
  let stage = $state<HTMLElement>();
  /** The zoomed scale, 1 for actual size; undefined fits the image to the pane without enlarging it. */
  let zoom = $state<number>();
  let fitted = $state(1);
  const scale = $derived(zoom ?? fitted);
  let bytes = $state<number>();
  /** Why the file can't be shown, in place of it. */
  let unshown = $state<string>();

  const fail = (error: unknown) => (editorStatus.error = String(error));

  // Allowed here, not on open, so a renamed file's new path is allowed too. The version makes a changed file load anew.
  $effect(() => {
    // A deleted file's tab has nothing on disk to load.
    if (image || tab.deleted) return;
    const { path, version = 0 } = tab;
    let stale = false;
    unshown = undefined;
    if (tab.media === "binary") {
      readFileSize(path).then((read) => {
        if (!stale) bytes = read;
      }, fail);
    } else {
      // Checked on each load, as a PDF rewritten on disk may now hold a page.
      const showable = tab.media === "pdf" ? checkIsPdf(path) : Promise.resolve(true);
      showable
        .then(async (ok) => {
          if (ok) await allowAsset([path]);
          if (stale) return;
          if (ok) loaded = `${convertFileSrc(path)}?v=${version}`;
          else unshown = "Not a PDF file";
        })
        .catch(fail);
    }
    return () => (stale = true);
  });

  function measure() {
    if (!img || !stage) return;
    natural = { width: img.naturalWidth, height: img.naturalHeight };
    // The stage's padding is not room for the image.
    const room = (side: number) => side - 2 * parseFloat(getComputedStyle(stage!).paddingLeft);
    fitted = Math.min(1, room(stage.clientWidth) / natural.width, room(stage.clientHeight) / natural.height);
  }

  /** Zooms to `next`, keeping the spot of the image at (`x`, `y`), by default the middle of the pane, where it is. */
  async function zoomTo(next: number | undefined, x?: number, y?: number) {
    if (!img || !stage) return;
    const box = stage.getBoundingClientRect();
    x ??= box.x + box.width / 2;
    y ??= box.y + box.height / 2;
    const before = img.getBoundingClientRect();
    const across = (x - before.x) / before.width;
    const down = (y - before.y) / before.height;
    zoom = next;
    await tick();
    const after = img.getBoundingClientRect();
    stage.scrollBy(after.x + across * after.width - x, after.y + down * after.height - y);
  }

  // A trackpad pinch reaches WebKit as gesture events, whose scale counts from where the pinch began.
  $effect(() => {
    const target = stage!;
    let start = 1;
    const pinch = (event: Event) => {
      if (!img?.naturalWidth) return;
      event.preventDefault();
      const { type, scale: factor, clientX, clientY } = event as Event & MouseEvent & { scale: number };
      if (type === "gesturestart") {
        measure();
        start = scale;
      } else {
        void zoomTo(pinchZoom(start, factor), clientX, clientY);
      }
    };
    const types = ["gesturestart", "gesturechange"];
    types.forEach((type) => target.addEventListener(type, pinch));
    return () => types.forEach((type) => target.removeEventListener(type, pinch));
  });

  // Declines anywhere but on a shown image, so the key reaches whoever else wants it.
  $effect(() => {
    if (!active) return;
    const zooming = (next: () => number | undefined) => () => {
      if (!img?.checkVisibility({ visibilityProperty: true }) || !img.naturalWidth) return false;
      measure();
      void zoomTo(next());
    };
    const unregister = [
      register(
        "image.zoomIn",
        zooming(() => zoomStep(scale, 1)),
      ),
      register(
        "image.zoomOut",
        zooming(() => zoomStep(scale, -1)),
      ),
      register(
        "image.zoomFit",
        zooming(() => undefined),
      ),
    ];
    return () => unregister.forEach((off) => off());
  });
</script>

<div bind:this={element} class="media" tabindex="-1">
  <div bind:this={stage} class="stage">
    {#if kind === "binary" || unshown}
      {#if unshown}
        <p>{unshown}</p>
      {:else if tab.deleted}
        <p>Deleted binary file</p>
      {:else if bytes !== undefined}
        <p>Binary file, {Math.ceil(bytes / 1024)} KB</p>
      {/if}
      {#if !tab.deleted}
        <button onclick={() => openPath(tab.path).catch(fail)}>Open in default app</button>
      {/if}
    {:else if src && kind === "image"}
      <img
        bind:this={img}
        {src}
        alt=""
        onload={measure}
        class={{ zoomed: zoom !== undefined, pixels: scale >= 1 }}
        style:width={zoom !== undefined && natural ? `${natural.width * zoom}px` : undefined}
      />
    {:else if src && kind === "audio"}
      <audio {src} controls onerror={() => (unshown = "Can't play this file")}></audio>
    {:else if src && kind === "pdf"}
      <iframe {src} title={tab.path}></iframe>
    {:else if src}
      <!-- A local file comes without a caption track. -->
      <!-- svelte-ignore a11y_media_has_caption -->
      <video {src} controls onerror={() => (unshown = "Can't play this file")}></video>
    {/if}
  </div>
  <footer>{natural ? `${natural.width}×${natural.height} · ${Math.round(scale * 100)}%` : ""}</footer>
</div>

<style>
  .media {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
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
    overflow: auto;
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

  /* Larger than the pane, it scrolls; auto margins center it without cutting off its start. */
  .stage:has(> .zoomed) {
    justify-content: flex-start;
  }

  img.zoomed {
    flex: none;
    max-width: none;
    max-height: none;
    margin: auto;
  }

  /* From actual size up, each pixel stays a sharp square, so a 16x16 texture stays readable. */
  img.pixels {
    image-rendering: pixelated;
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
