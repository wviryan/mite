<script lang="ts" generics="T">
  // A popup above the status bar: a list narrowed by a filter field, one item picked.
  let {
    items,
    key,
    label,
    chosen,
    filter,
    note,
    placeholder,
    onpick,
    onclose,
  }: {
    items: T[];
    key: (item: T) => string;
    label: (item: T) => string;
    /** Whether the item is the current choice, shown checked. */
    chosen: (item: T) => boolean;
    filter: (items: T[], query: string) => T[];
    /** Dim text after the label. */
    note?: (item: T) => string;
    placeholder: string;
    onpick: (item: T) => void;
    onclose: () => void;
  } = $props();

  let input = $state<HTMLInputElement>();
  let list = $state<HTMLElement>();
  let panel = $state<HTMLElement>();
  let query = $state("");
  /** The highlighted item, by key: the list can shift while open. Starts on the choice, so Enter keeps it. */
  let selected = $state(initial());
  const matches = $derived(filter(items, query));
  const index = $derived(matches.findIndex((item) => key(item) === selected));
  /** What had focus before the popup, to give it back. */
  const returnTo = document.activeElement;

  function initial() {
    const item = items.find(chosen);
    return item === undefined ? undefined : key(item);
  }

  $effect(() => input?.focus());

  $effect(() => {
    list?.children[index]?.scrollIntoView({ block: "nearest" });
  });

  function close() {
    onclose();
    if (returnTo instanceof HTMLElement) returnTo.focus();
  }

  function pick(item: T) {
    onpick(item);
    close();
  }

  /** Arrow keys move the selection, Enter picks it, Esc closes. */
  function onkeydown(event: KeyboardEvent) {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (event.key === "Escape") close();
    else if (step) {
      // With nothing highlighted, stepping up starts at the last one.
      const from = index < 0 && step < 0 ? 0 : index;
      const next = matches[(from + step + matches.length) % matches.length];
      selected = next === undefined ? undefined : key(next);
    } else if (event.key === "Enter") {
      if (index >= 0) pick(matches[index]);
    } else return;
    event.preventDefault();
  }

  /** Closes when a shortcut or Tab moves focus elsewhere, leaving the focus there. */
  function onfocusout({ relatedTarget }: FocusEvent) {
    if (relatedTarget instanceof Node && !panel?.contains(relatedTarget)) onclose();
  }
</script>

<div class="popup-backdrop" role="presentation" onclick={close}></div>
<!-- Focusable, so a click on the list or its scrollbar keeps the keys working. -->
<div class="popup panel" role="dialog" tabindex="-1" bind:this={panel} {onkeydown} {onfocusout}>
  <input
    class="popup-input"
    bind:this={input}
    bind:value={query}
    oninput={() => (selected = matches.length ? key(matches[0]) : undefined)}
    {placeholder}
    spellcheck="false"
    autocomplete="off"
    autocapitalize="off"
  />
  <ul class="popup-list" role="listbox" bind:this={list}>
    {#each matches as item (key(item))}
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <li role="option" aria-selected={key(item) === selected} title={label(item)} onclick={() => pick(item)}>
        <span class="check">{chosen(item) ? "✓" : ""}</span>
        <span class="label">{label(item)}</span>
        {#if note}<span class="note">{note(item)}</span>{/if}
      </li>
    {/each}
  </ul>
</div>

<style>
  .panel {
    position: absolute;
    bottom: calc(100% + 8px);
    left: 50%;
    z-index: 10;
    width: min(480px, 90vw);
    transform: translateX(-50%);
  }

  /* About ten rows. */
  ul {
    max-height: 265px;
  }

  .check {
    flex: none;
    width: 12px;
    color: var(--accent);
  }

  .label {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .note {
    flex: none;
    opacity: 0.6;
  }
</style>
