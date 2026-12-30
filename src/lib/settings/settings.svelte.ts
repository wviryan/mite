import { Channel, invoke } from "@tauri-apps/api/core";
import { loadKeymap, recording, shortcuts } from "../keys/bindings.svelte";
import { register } from "../keys/commands";
import { defaultKeymap } from "../keys/keymap";

export type Setting = keyof typeof defaults;

const defaults = { "editor.fontSize": 13, "editor.tabWidth": 2, "terminal.fontSize": 13 };
/** The whole numbers each setting accepts, both ends included. */
export const ranges: Record<Setting, [number, number]> = {
  "editor.fontSize": [6, 72],
  "editor.tabWidth": [1, 16],
  "terminal.fontSize": [6, 72],
};

/** The active settings: the defaults with the valid overrides of settings.json. */
export const settings = $state({ ...defaults });
/** Problems in settings.json (bad JSON, bad values), shown until the next load. */
export const settingsStatus = $state({ error: "" });

/** The settings screen: whether it has the main area, the settings settings.json names, and its last failed write. */
export const screen = $state({ shown: false, overridden: [] as string[], error: "" });

register("settings.toggle", () => (screen.shown = !screen.shown));

const inRange = (key: Setting, value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= ranges[key][0] && value <= ranges[key][1];

export async function loadSettings() {
  try {
    const overrides = await invoke<Record<string, unknown>>("load_settings");
    const loaded = { ...defaults };
    const errors: string[] = [];
    for (const key of Object.keys(ranges) as Setting[]) {
      if (!(key in overrides)) continue;
      const value = overrides[key];
      if (inRange(key, value)) loaded[key] = value;
      else errors.push(`${key}: expected a whole number from ${ranges[key].join(" to ")}`);
    }
    Object.assign(settings, loaded);
    screen.overridden = Object.keys(overrides);
    settingsStatus.error = errors.join("; ");
  } catch (error) {
    settingsStatus.error = String(error);
  }
}

/** Writes a setting to settings.json, or removes it there when it is the default; false when out of range. */
export async function setSetting(key: Setting, value: number): Promise<boolean> {
  if (!inRange(key, value)) return false;
  if (value === defaults[key]) await resetOverride("settings", key);
  else await write("set_override", { file: "settings", key, value });
  return true;
}

/** Makes a focused terminal keep the command's chord for the shell, or gives it back to mite. */
export async function passThrough(command: string, pass: boolean) {
  await writeShortcut(command, shortcuts.keymap[command] ?? "", pass);
}

/** Binds `chord` to the command ("" unbinds it), keeping whether a terminal gets it. */
export async function setShortcut(command: string, chord: string) {
  await writeShortcut(command, chord, shortcuts.passToTerminal.has(command));
}

// The default needs no override.
async function writeShortcut(command: string, chord: string, pass: boolean) {
  const file = "keybindings";
  if (!pass && chord === defaultKeymap[command]) await resetOverride(file, command);
  else await write("set_override", { file, key: command, value: pass ? { chord, passToTerminal: true } : chord });
}

export async function resetOverride(file: "settings" | "keybindings", key: string) {
  await write("reset_override", { file, key });
}

// The config watcher reloads what was written, so the screen and the app follow the files.
async function write(command: string, args: Record<string, unknown>) {
  try {
    await invoke(command, args);
    screen.error = "";
  } catch (error) {
    screen.error = String(error);
  }
}

/** Reloads settings and shortcuts after any change in the config dir, so hand edits apply without a restart. */
export async function watchConfig() {
  const path = await invoke<string>("config_dir");
  const onChange = new Channel<string[]>();
  onChange.onmessage = () => {
    if (recording.active) return;
    loadKeymap();
    loadSettings();
  };
  await invoke("watch", { path, onChange });
}
