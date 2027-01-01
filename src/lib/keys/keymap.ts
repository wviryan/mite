/** Command id -> chord, e.g. `{ "file.save": "Cmd+S" }`. Chords are normalised by `parseChord`. */
export type Keymap = Record<string, string>;
/** A keybindings.json entry: a chord, or a chord whose key press a focused terminal keeps for the shell. */
export type Override = string | { chord: string; passToTerminal?: boolean };

export const defaultKeymap: Keymap = {
  "file.save": "Cmd+S",
  "tab.close": "Cmd+W",
  "tab.next": "Cmd+Alt+ArrowRight",
  "tab.previous": "Cmd+Alt+ArrowLeft",
  "edit.undo": "Cmd+Z",
  "edit.redo": "Cmd+Shift+Z",
  "markdown.toggle": "Cmd+E",
  "tree.toggleIgnored": "Cmd+Shift+.",
  "tree.up": "ArrowUp",
  "tree.down": "ArrowDown",
  "tree.collapse": "ArrowLeft",
  "tree.expand": "ArrowRight",
  "tree.extendUp": "Shift+ArrowUp",
  "tree.extendDown": "Shift+ArrowDown",
  "tree.open": "Space",
  "tree.openFinder": "Cmd+ArrowDown",
  "tree.rename": "Enter",
  "tree.trash": "Cmd+Backspace",
  "tree.newFile": "Cmd+N",
  "tree.newFolder": "Cmd+Shift+N",
  "terminal.newTab": "Cmd+T",
  "terminal.toggle": "Cmd+J",
  "terminal.clear": "Cmd+K",
  "terminal.find": "Cmd+F",
  "quickOpen.show": "Cmd+P",
  "search.toggle": "Cmd+Shift+F",
  "workspace.open": "Cmd+O",
  "workspace.close": "Cmd+Shift+W",
  "settings.toggle": "Cmd+,",
};

/** What the settings screen calls each command. */
export const commandNames: Record<string, string> = {
  "file.save": "Save file",
  "tab.close": "Close tab",
  "tab.next": "Next tab",
  "tab.previous": "Previous tab",
  "edit.undo": "Undo",
  "edit.redo": "Redo",
  "markdown.toggle": "Show Markdown rendered or as text",
  "tree.toggleIgnored": "Show or hide ignored files",
  "tree.up": "Tree: previous row",
  "tree.down": "Tree: next row",
  "tree.collapse": "Tree: close folder or go to parent",
  "tree.expand": "Tree: open folder",
  "tree.extendUp": "Tree: extend selection up",
  "tree.extendDown": "Tree: extend selection down",
  "tree.open": "Tree: open selected row",
  "tree.openFinder": "Tree: open selected row (Finder style)",
  "tree.rename": "Tree: rename selected row",
  "tree.trash": "Tree: move selection to the Trash",
  "tree.newFile": "New file",
  "tree.newFolder": "New folder",
  "terminal.newTab": "New terminal",
  "terminal.toggle": "Show or hide terminal",
  "terminal.clear": "Clear terminal",
  "terminal.find": "Find in terminal",
  "quickOpen.show": "Go to file",
  "search.toggle": "Search in folder",
  "workspace.open": "Open folder",
  "workspace.close": "Close folder",
  "settings.toggle": "Show or hide settings",
};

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
