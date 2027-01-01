<script lang="ts">
  import { on } from "svelte/events";
  import { renderMarkdown } from "./markdown";
  import { colorFences } from "./markdownCode";

  let { text, element = $bindable() }: { text: string; element?: HTMLElement } = $props();

  const html = $derived(renderMarkdown(text));

  // New HTML brings plain code blocks.
  $effect(() => {
    void html;
    if (element) colorFences(element);
  });

  // Following a link would replace the app with the page it points to.
  function page(node: HTMLElement) {
    element = node;
    const off = on(node, "click", (event) => {
      if ((event.target as Element).closest("a")) event.preventDefault();
    });
    return () => {
      off();
      element = undefined;
    };
  }
</script>

<article {@attach page} tabindex="-1">
  <!-- eslint-disable-next-line svelte/no-at-html-tags -- renderMarkdown escapes the file's HTML -->
  {@html html}
</article>

<style>
  article {
    min-height: 0;
    overflow: auto;
    padding: 8px 24px;
    line-height: 1.6;
    overflow-wrap: break-word;
    outline: none;
  }

  article :global(li.task) {
    list-style: none;
  }

  /* The box takes the bullet's place, and only shows the state: the file is edited in the text view. */
  article :global(li.task input) {
    margin: 0 0.5em 0 -1.4em;
    vertical-align: -1px;
    pointer-events: none;
  }

  article :global(li.done) {
    color: var(--dim);
  }

  article :global(a) {
    color: var(--accent);
  }

  article :global(:is(code, pre)) {
    font-family: var(--mono);
    font-size: 0.9em;
    background: var(--panel);
    border-radius: 4px;
  }

  article :global(code) {
    padding: 1px 4px;
  }

  article :global(pre) {
    overflow: auto;
    padding: 12px;
  }

  article :global(pre code) {
    padding: 0;
    font-size: 1em;
  }

  article :global(blockquote) {
    margin-left: 0;
    padding-left: 12px;
    color: var(--dim);
    border-left: 3px solid var(--control-border);
  }

  article :global(table) {
    border-collapse: collapse;
  }

  article :global(:is(th, td)) {
    padding: 4px 10px;
    border: 1px solid var(--control-border);
  }

  article :global(img) {
    max-width: 100%;
  }

  article :global(hr) {
    border: 0;
    border-top: 1px solid var(--control-border);
  }
</style>
