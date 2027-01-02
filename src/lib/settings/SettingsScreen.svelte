<script lang="ts">
  import { recording, shortcuts } from "../keys/bindings.svelte";
  import { chordOf, commands, defaultKeymap } from "../keys/keymap";
  import { assign, groupCommands, holderOf, recordable } from "./record";
  import {
    type NumberSetting,
    choices,
    endRecording,
    isChoice,
    passThrough,
    ranges,
    resetOverride,
    screen,
    type Setting,
    setSetting,
    settingNames,
    setShortcut,
    settings,
  } from "./settings.svelte";

  const commandGroups = groupCommands(Object.keys(defaultKeymap));

  let section: HTMLElement;

  // The command whose next key press is its new shortcut, and a recorded chord another command already has.
  let target = $state("");
  let taken = $state({ command: "", chord: "" });

  // Takes the keyboard from the hidden editor or terminal.
  $effect(() => section.focus());
  // Closing the screen mid-recording gives the shortcuts back.
  $effect(() => () => endRecording());

  function record(command: string) {
    target = command;
    taken = { command: "", chord: "" };
    recording.active = true;
  }

  function stopRecording() {
    target = "";
    endRecording();
  }

  function capture(event: KeyboardEvent) {
    if (!target) return;
    event.preventDefault();
    event.stopPropagation();
    const chord = chordOf(event);
    if (chord === "Escape") return stopRecording();
    if (!chord || !recordable(chord)) return;
    const command = target;
    stopRecording();
    if (holderOf(shortcuts.keymap, command, chord)) taken = { command, chord };
    else save(command, chord);
  }

  // One write at a time: each rewrites the whole file.
  async function save(command: string, chord: string) {
    taken = { command: "", chord: "" };
    for (const [name, key] of Object.entries(assign(shortcuts.keymap, command, chord))) await setShortcut(name, key);
  }

  function keydown(event: KeyboardEvent) {
    // A picker over the screen keeps its own Esc.
    if (event.key !== "Escape" || event.defaultPrevented) return;
    if (taken.command) taken = { command: "", chord: "" };
    else screen.shown = false;
  }

  async function change(key: NumberSetting, input: HTMLInputElement) {
    if (!(await setSetting(key, input.valueAsNumber))) input.value = String(settings[key]);
  }
</script>

<svelte:window onkeydowncapture={capture} onkeydown={keydown} />

<section bind:this={section} tabindex="-1" aria-label="Settings">
  <h2>Settings</h2>
  {#if screen.error}
    <p>{screen.error}</p>
  {/if}

  <table>
    <tbody>
      {#each Object.keys(settingNames) as Setting[] as key (key)}
        <tr>
          <td title={key}>{settingNames[key]}</td>
          <td>
            {#if isChoice(key)}
              <select
                aria-label={settingNames[key]}
                value={settings[key]}
                onchange={(event) => setSetting(key, event.currentTarget.value)}
              >
                {#each choices[key] as [value, label] (value)}
                  <option {value}>{label}</option>
                {/each}
              </select>
            {:else}
              <input
                type="number"
                aria-label={settingNames[key]}
                min={ranges[key][0]}
                max={ranges[key][1]}
                value={settings[key]}
                onchange={(event) => change(key, event.currentTarget)}
              />
            {/if}
          </td>
          <td>
            {#if screen.overridden.includes(key)}
              <button onclick={() => resetOverride("settings", key)}>Reset</button>
            {/if}
          </td>
          <!-- The shortcut table has four columns; so must this one, or its columns stretch. -->
          <td></td>
        </tr>
      {/each}
    </tbody>
  </table>

  <hr />

  <h2>Shortcuts</h2>
  <table>
    <thead>
      <tr>
        <th>Command</th>
        <th>Shortcut</th>
        <th title="A focused terminal sends the keys to the shell">Pass to terminal</th>
        <th></th>
      </tr>
    </thead>
    {#each commandGroups as group (group.title)}
      <tbody>
        <tr>
          <td colspan="4"><h3>{group.title}</h3></td>
        </tr>
        {#each group.ids as command (command)}
          <tr>
            <td title={command}>{commands[command].name}</td>
            <td>
              <button class="shortcut" title="Record a new shortcut" onclick={() => record(command)}>
                {#if target === command}
                  Press keys, Esc cancels
                {:else}
                  <kbd>{shortcuts.keymap[command] ?? "none"}</kbd>
                {/if}
              </button>
              {#if taken.command === command}
                <p>
                  {taken.chord} is bound to {commands[holderOf(shortcuts.keymap, command, taken.chord)!]?.name}:
                  replace?
                </p>
                <button onclick={() => save(command, taken.chord)}>Replace</button>
                <button onclick={() => (taken = { command: "", chord: "" })}>Cancel</button>
              {/if}
            </td>
            <td>
              <input
                type="checkbox"
                aria-label="Pass {commands[command].name} to terminal"
                checked={shortcuts.passToTerminal.has(command)}
                onchange={(event) => passThrough(command, event.currentTarget.checked)}
              />
            </td>
            <td>
              {#if shortcuts.overridden.includes(command)}
                <button onclick={() => resetOverride("keybindings", command)}>Reset</button>
              {/if}
            </td>
          </tr>
        {/each}
      </tbody>
    {/each}
  </table>
</section>

<style>
  section {
    overflow: auto;
    padding: 0 16px 16px;
    font-size: 14px;
    text-align: left;
    outline: none;
  }

  h2 {
    margin: 16px 0 8px;
    font-size: 17px;
  }

  /* Group headings: bright and underlined, so each area reads as its own block. */
  h3 {
    margin: 20px 0 4px;
    padding-bottom: 4px;
    border-bottom: 1px solid var(--border);
    font-size: 13px;
    font-weight: 600;
  }

  hr {
    margin: 16px 0 0;
    border: 0;
    border-top: 1px solid var(--border);
  }

  p {
    margin: 0;
    color: var(--error);
  }

  /* Both tables share these column widths, so their columns line up. */
  table {
    width: 680px;
    table-layout: fixed;
    border-collapse: collapse;
  }

  th:nth-child(1),
  td:nth-child(1) {
    width: 240px;
  }

  th:nth-child(2),
  td:nth-child(2) {
    width: 200px;
  }

  th:nth-child(3),
  td:nth-child(3) {
    width: 160px;
  }

  th,
  td {
    padding: 3px 16px 3px 0;
    font-weight: normal;
    text-align: left;
  }

  th {
    color: var(--dim);
  }

  input[type="number"],
  select,
  button {
    border: 1px solid var(--control-border);
    border-radius: 4px;
    color: inherit;
    font: inherit;
    background: var(--panel);
  }

  input[type="number"],
  select,
  .shortcut {
    box-sizing: border-box;
    width: 100%;
    height: 24px;
    text-align: left;
  }

  input[type="number"] {
    padding: 2px 8px;
  }

  select {
    appearance: none;
    padding: 2px 24px 2px 8px;
    background: var(--panel) var(--chevron) no-repeat right 8px center;
  }

  button {
    padding: 2px 8px;
    cursor: default;
  }

  kbd {
    font-family: inherit;
  }
</style>
