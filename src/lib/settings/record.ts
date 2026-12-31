import { commandFor, type Keymap } from "../keys/keymap";

/** The shortcuts to write so `command` gets `chord`: the chord, and "" for every other command that held it. */
export function assign(keymap: Keymap, command: string, chord: string): Keymap {
  const holders = Object.keys(keymap).filter((other) => other !== command && keymap[other] === chord);
  return { [command]: chord, ...Object.fromEntries(holders.map((holder) => [holder, ""])) };
}

/** Whether a chord may become a shortcut: a plain or Shift-only key would swallow typing, unless it is an F key. */
export function recordable(chord: string): boolean {
  return /^(Cmd|Ctrl|Alt)\+|(^|\+)F\d+$/.test(chord);
}

/** The command other than `command` that `chord` already runs. */
export function holderOf(keymap: Keymap, command: string, chord: string): string | undefined {
  const holder = commandFor(keymap, chord);
  return holder === command ? undefined : holder;
}

// The settings screen's shortcut groups, by command id prefix; the last one also takes unknown prefixes.
const groups = [
  { title: "Files and tabs", prefixes: ["file", "tab", "workspace"] },
  { title: "Editing", prefixes: ["edit"] },
  { title: "File tree", prefixes: ["tree"] },
  { title: "Terminal", prefixes: ["terminal"] },
  { title: "Search", prefixes: ["search", "quickOpen"] },
  { title: "App", prefixes: ["settings"] },
];

/** The command ids by area, in their given order inside each group; empty groups are left out. */
export function groupCommands(ids: string[]): { title: string; ids: string[] }[] {
  const titleOf = (id: string) =>
    (groups.find((group) => group.prefixes.includes(id.split(".")[0])) ?? groups[groups.length - 1]).title;
  return groups
    .map(({ title }) => ({ title, ids: ids.filter((id) => titleOf(id) === title) }))
    .filter((group) => group.ids.length);
}
