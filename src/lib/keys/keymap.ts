/** Command id -> chord, e.g. `{ "file.save": "Cmd+S" }`. Chords are normalised by `parseChord`. */
export type Keymap = Record<string, string>;

export const defaultKeymap: Keymap = {
  "file.save": "Cmd+S",
  "edit.undo": "Cmd+Z",
  "edit.redo": "Cmd+Shift+Z",
  "tree.toggleIgnored": "Cmd+Shift+.",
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
    /^Key([A-Z])$/.exec(event.code)?.[1] ??
    /^Digit(\d)$/.exec(event.code)?.[1] ??
    punctuation[event.code] ??
    (event.key.length === 1 ? event.key.toUpperCase() : event.key);
  const held = [event.metaKey, event.ctrlKey, event.altKey, event.shiftKey];
  return [...modifiers.filter((_, i) => held[i]), key].join("+");
}

/** `defaults` with each valid override's chord in place of its command's default; invalid ones are reported. */
export function withOverrides(defaults: Keymap, overrides: Keymap): { keymap: Keymap; errors: string[] } {
  const keymap = { ...defaults };
  const errors: string[] = [];
  for (const [command, chord] of Object.entries(overrides)) {
    try {
      keymap[command] = parseChord(chord);
    } catch (error) {
      errors.push(`${command}: ${(error as Error).message}`);
    }
  }
  return { keymap, errors };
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
