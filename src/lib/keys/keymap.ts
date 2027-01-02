/** Command id -> chord, e.g. `{ "file.save": "Cmd+S" }`. Chords are normalised by `parseChord`. */
export type Keymap = Record<string, string>;
/** A keybindings.json entry: a chord, or a chord whose key press a focused terminal keeps for the shell. */
export type Override = string | { chord: string; passToTerminal?: boolean };

/** Every command: its default chord and what the settings screen calls it. */
export const commands: Record<string, { chord: string; name: string }> = {
  "file.save": { chord: "Cmd+S", name: "Save file" },
  "tab.close": { chord: "Cmd+W", name: "Close tab" },
  "tab.next": { chord: "Cmd+Alt+ArrowRight", name: "Next tab" },
  "tab.previous": { chord: "Cmd+Alt+ArrowLeft", name: "Previous tab" },
  "edit.undo": { chord: "Cmd+Z", name: "Undo" },
  "edit.redo": { chord: "Cmd+Shift+Z", name: "Redo" },
  "markdown.toggle": { chord: "Cmd+E", name: "Show Markdown or SVG rendered or as text" },
  "image.zoomIn": { chord: "Cmd+=", name: "Zoom image in" },
  "image.zoomOut": { chord: "Cmd+-", name: "Zoom image out" },
  "image.zoomFit": { chord: "Cmd+0", name: "Fit image to the pane" },
  "tree.toggleIgnored": { chord: "Cmd+Shift+.", name: "Show or hide ignored files" },
  "tree.up": { chord: "ArrowUp", name: "Tree: previous row" },
  "tree.down": { chord: "ArrowDown", name: "Tree: next row" },
  "tree.collapse": { chord: "ArrowLeft", name: "Tree: close folder or go to parent" },
  "tree.expand": { chord: "ArrowRight", name: "Tree: open folder" },
  "tree.extendUp": { chord: "Shift+ArrowUp", name: "Tree: extend selection up" },
  "tree.extendDown": { chord: "Shift+ArrowDown", name: "Tree: extend selection down" },
  "tree.open": { chord: "Space", name: "Tree: open selected row" },
  "tree.openFinder": { chord: "Cmd+ArrowDown", name: "Tree: open selected row (Finder style)" },
  "tree.rename": { chord: "Enter", name: "Tree: rename selected row" },
  "tree.trash": { chord: "Cmd+Backspace", name: "Tree: move selection to the Trash" },
  "tree.newFile": { chord: "Cmd+N", name: "New file" },
  "tree.newFolder": { chord: "Cmd+Shift+N", name: "New folder" },
  "terminal.newTab": { chord: "Cmd+T", name: "New terminal" },
  "terminal.toggle": { chord: "Cmd+J", name: "Show or hide terminal" },
  "terminal.clear": { chord: "Cmd+K", name: "Clear terminal" },
  "terminal.find": { chord: "Cmd+F", name: "Find in terminal" },
  "quickOpen.show": { chord: "Cmd+P", name: "Go to file" },
  "search.toggle": { chord: "Cmd+Shift+F", name: "Search in folder" },
  "workspace.open": { chord: "Cmd+O", name: "Open folder" },
  "workspace.close": { chord: "Cmd+Shift+W", name: "Close folder" },
  "settings.toggle": { chord: "Cmd+,", name: "Show or hide settings" },
};

export const defaultKeymap: Keymap = Object.fromEntries(
  Object.entries(commands).map(([command, { chord }]) => [command, chord]),
);

// Chords list modifiers in this order, then one key.
const modifiers = ["Cmd", "Ctrl", "Alt", "Shift"] as const;
const modifierAliases: Record<string, (typeof modifiers)[number]> = {
  cmd: "Cmd",
  command: "Cmd",
  meta: "Cmd",
  ctrl: "Ctrl",
  control: "Ctrl",
  alt: "Alt",
  option: "Alt",
  opt: "Alt",
  shift: "Shift",
};

// Physical punctuation keys by `KeyboardEvent.code`, so Shift+. stays "." instead of ">".
const punctuation: Record<string, string> = {
  Period: ".",
  Comma: ",",
  Slash: "/",
  Backslash: "\\",
  Semicolon: ";",
  Quote: "'",
  Backquote: "`",
  BracketLeft: "[",
  BracketRight: "]",
  Minus: "-",
  Equal: "=",
};

/** Normalises a chord like "shift+cmd+z" to "Cmd+Shift+Z"; throws when it has no key or an unknown modifier. */
export function parseChord(chord: string): string {
  const parts = chord.split("+").map((part) => part.trim());
  const key = parts.pop();
  if (!key) throw new Error(`"${chord}" has no key`);
  const found = new Set(
    parts.map((part) => {
      const modifier = modifierAliases[part.toLowerCase()];
      if (!modifier) throw new Error(`"${chord}": "${part}" is not a modifier`);
      return modifier;
    }),
  );
  if (modifierAliases[key.toLowerCase()]) throw new Error(`"${chord}" has no key`);
  const name = key.length === 1 ? key.toUpperCase() : key[0].toUpperCase() + key.slice(1);
  return [...modifiers.filter((m) => found.has(m)), name].join("+");
}

type KeyPress = Pick<KeyboardEvent, "code" | "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">;

/** The chord a key press makes, by physical key so layouts and Shift don't change it; null for a lone modifier. */
export function chordOf(event: KeyPress): string | null {
  if (["Meta", "Control", "Alt", "Shift"].includes(event.key)) return null;
  const key =
    (event.code === "Space" ? "Space" : undefined) ??
    /^Key([A-Z])$/.exec(event.code)?.[1] ??
    /^Digit(\d)$/.exec(event.code)?.[1] ??
    punctuation[event.code] ??
    (event.key.length === 1 ? event.key.toUpperCase() : event.key);
  const held = [event.metaKey, event.ctrlKey, event.altKey, event.shiftKey];
  return [...modifiers.filter((_, i) => held[i]), key].join("+");
}

/**
 * `defaults` with each valid override's chord in place of its command's default, plus the commands whose override
 * passes their chord through to a focused terminal; an empty chord unbinds its command, invalid overrides are
 * reported.
 */
export function withOverrides(
  defaults: Keymap,
  overrides: Record<string, Override>,
): { keymap: Keymap; passToTerminal: Set<string>; errors: string[] } {
  const keymap = { ...defaults };
  const passToTerminal = new Set<string>();
  const errors: string[] = [];
  for (const [command, override] of Object.entries(overrides)) {
    try {
      const chord = typeof override === "string" ? override : override?.chord;
      if (typeof chord !== "string") throw new Error('expected a chord or { "chord": ..., "passToTerminal": true }');
      if (chord === "") delete keymap[command];
      else keymap[command] = parseChord(chord);
      if (typeof override === "object" && override.passToTerminal) passToTerminal.add(command);
    } catch (error) {
      errors.push(`${command}: ${(error as Error).message}`);
    }
  }
  return { keymap, passToTerminal, errors };
}

/** With a terminal focused, a bound chord runs its command only if it uses Cmd and isn't passed through to the shell. */
export function goesToMiteFromTerminal(chord: string, command: string, passToTerminal: Set<string>): boolean {
  return chord.startsWith("Cmd+") && !passToTerminal.has(command);
}

export function commandFor(keymap: Keymap, chord: string): string | undefined {
  return Object.keys(keymap).find((command) => keymap[command] === chord);
}

/** Chords bound to more than one command. */
export function conflicts(keymap: Keymap): { chord: string; commands: string[] }[] {
  const byChord = new Map<string, string[]>();
  for (const [command, chord] of Object.entries(keymap)) byChord.set(chord, [...(byChord.get(chord) ?? []), command]);
  return [...byChord].filter(([, commands]) => commands.length > 1).map(([chord, commands]) => ({ chord, commands }));
}
