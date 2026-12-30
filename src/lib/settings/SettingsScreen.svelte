<script lang="ts">
  import { shortcuts } from "../keys/bindings.svelte";
  import { defaultKeymap } from "../keys/keymap";
  import { passThrough, ranges, resetOverride, screen, type Setting, setSetting, settings } from "./settings.svelte";

  let section: HTMLElement;

  // Takes the keyboard from the hidden editor or terminal.
  $effect(() => section.focus());

  function keydown(event: KeyboardEvent) {
    // A picker over the screen keeps its own Esc.
    if (event.key === "Escape" && !event.defaultPrevented) screen.shown = false;
  }

  async function change(key: Setting, input: HTMLInputElement) {
    if (!(await setSetting(key, input.valueAsNumber))) input.value = String(settings[key]);
  }
</script>

<svelte:window onkeydown={keydown} />

<section bind:this={section} tabindex="-1" aria-label="Settings">
  <h2>Settings</h2>
  {#if screen.error}
    <p>{screen.error}</p>
  {/if}

  <table>
    <tbody>
      {#each Object.keys(ranges) as Setting[] as key (key)}
        <tr>
          <td>{key}</td>
          <td>
            <input
              type="number"
              aria-label={key}
              min={ranges[key][0]}
              max={ranges[key][1]}
              value={settings[key]}
              onchange={(event) => change(key, event.currentTarget)}
            />
          </td>
          <td>
            {#if screen.overridden.includes(key)}
              <button onclick={() => resetOverride("settings", key)}>Reset</button>
            {/if}
          </td>
        </tr>
      {/each}
    </tbody>
  </table>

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
    <tbody>
      {#each Object.keys(defaultKeymap) as command (command)}
        <tr>
          <td>{command}</td>
          <td><kbd>{shortcuts.keymap[command]}</kbd></td>
          <td>
            <input
              type="checkbox"
              aria-label="Pass {command} to terminal"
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
  </table>
</section>

<style>
  section {
    overflow: auto;
    padding: 0 16px 16px;
    font-size: 13px;
    text-align: left;
    outline: none;
  }

  h2 {
    margin: 16px 0 8px;
    font-size: 15px;
  }

  p {
    margin: 0;
    color: #f48771;
  }

  th,
  td {
    min-width: 80px;
    padding: 3px 24px 3px 0;
    font-weight: normal;
    text-align: left;
  }

  th {
    color: #9d9d9d;
  }

  input[type="number"],
  button {
    border: 1px solid #454545;
    border-radius: 4px;
    color: inherit;
    font: inherit;
    background: #252526;
  }

  input[type="number"] {
    width: 64px;
    padding: 2px 6px;
  }

  kbd {
    font-family: ui-monospace, Menlo, monospace;
  }
</style>
