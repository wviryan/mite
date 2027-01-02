import * as api from "./api";
import { runCommand } from "./commands";
import {
  chordOf,
  commandFor,
  conflicts,
  defaultKeymap,
  goesToMiteFromTerminal,
  type Keymap,
  withOverrides,
} from "./keymap";

/**
 * The active shortcuts: defaults until keybindings.json is loaded, then the defaults with its overrides.
 * `passToTerminal` has the commands whose chord a focused terminal keeps for the shell; `overridden` the commands
 * keybindings.json names.
 */
export const shortcuts = $state({
  keymap: defaultKeymap as Keymap,
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- replaced whole, never mutated
  passToTerminal: new Set<string>(),
  overridden: [] as string[],
});
/** Problems in keybindings.json (bad JSON, bad chords, conflicts), shown until the next load. */
export const keymapStatus = $state({ error: "" });
/** Set while the next key press is being recorded as a shortcut: shortcuts and config reloads pause. */
export const recording = $state({ active: false });

// Replies can arrive in either order: only the latest call's is applied.
let loads = 0;

export async function loadKeymap() {
  const load = ++loads;
  try {
    const overrides = await api.loadKeymap();
    if (load !== loads) return;
    const loaded = withOverrides(defaultKeymap, overrides);
    shortcuts.keymap = loaded.keymap;
    shortcuts.passToTerminal = loaded.passToTerminal;
    shortcuts.overridden = Object.keys(overrides);
    const clashes = conflicts(shortcuts.keymap).map(
      ({ chord, commands }) => `${chord} is bound to ${commands.join(" and ")}`,
    );
    keymapStatus.error = [...loaded.errors, ...clashes].join("; ");
  } catch (error) {
    if (load === loads) keymapStatus.error = String(error);
  }
}

/**
 * The one keydown listener (capture phase, so it runs before CodeMirror and xterm): a bound, registered chord runs
 * its command. In a terminal only Cmd chords do, so Ctrl, Alt and Esc keys reach the shell.
 */
export function dispatchKey(event: KeyboardEvent) {
  if (recording.active) return;
  const chord = chordOf(event);
  const command = chord && commandFor(shortcuts.keymap, chord);
  if (!command) return;
  const inTerminal = event.target instanceof Element && event.target.closest(".xterm") !== null;
  if (inTerminal && !goesToMiteFromTerminal(chord, command, shortcuts.passToTerminal)) return;
  if (runCommand(command)) {
    event.preventDefault();
    event.stopPropagation();
  }
}
