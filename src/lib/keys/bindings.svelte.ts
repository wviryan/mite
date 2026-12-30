import { invoke } from "@tauri-apps/api/core";
import { runCommand } from "./commands";
import { chordOf, commandFor, conflicts, defaultKeymap, type Keymap, withOverrides } from "./keymap";

/** The active shortcuts: defaults until keybindings.json is loaded, then the defaults with its overrides. */
let keymap: Keymap = defaultKeymap;
/** Problems in keybindings.json (bad JSON, bad chords, conflicts), shown until the next load. */
export const keymapStatus = $state({ error: "" });

export async function loadKeymap() {
  try {
    const loaded = withOverrides(defaultKeymap, await invoke<Keymap>("load_keymap"));
    keymap = loaded.keymap;
    const clashes = conflicts(keymap).map(({ chord, commands }) => `${chord} is bound to ${commands.join(" and ")}`);
    keymapStatus.error = [...loaded.errors, ...clashes].join("; ");
  } catch (error) {
    keymapStatus.error = String(error);
  }
}

/** The one keydown listener (capture phase, so it runs before CodeMirror): a bound, registered chord runs its command. */
export function dispatchKey(event: KeyboardEvent) {
  const chord = chordOf(event);
  const command = chord && commandFor(keymap, chord);
  if (command && runCommand(command)) {
    event.preventDefault();
    event.stopPropagation();
  }
}
