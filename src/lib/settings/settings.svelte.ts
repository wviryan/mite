import { Channel } from "@tauri-apps/api/core";
import { loadKeymap, recording, shortcuts } from "../keys/bindings.svelte";
import { register } from "../keys/commands";
import { defaultKeymap } from "../keys/keymap";
import { unwatchFolder, watchFolder } from "../workspace/api";
import { parentOf } from "../workspace/paths";
import * as api from "./api";

export type Setting = keyof typeof defaults;
export type ChoiceSetting = "code.font" | "git.commitDiff";
export type NumberSetting = Exclude<Setting, ChoiceSetting>;

const defaults = {
  "code.font": "Lilex",
  "editor.fontSize": 15,
  "editor.tabWidth": 2,
  "terminal.fontSize": 15,
  "git.commitDiff": "since",
};
/** What the settings screen calls each setting. */
export const settingNames: Record<Setting, string> = {
  "code.font": "Code font",
  "editor.fontSize": "Editor font size",
  "editor.tabWidth": "Tab width",
  "terminal.fontSize": "Terminal font size",
  "git.commitDiff": "Commit diff",
};
/** The fonts "code.font", the editor and terminal font, accepts: the bundled ones (Lilex, the default, is Zed's), then monospace fonts macOS ships. */
export const fonts = ["Lilex", "JetBrains Mono", "SF Mono", "Menlo", "Monaco", "Courier New"];
/** The CSS font list for a font; the system monospace, which is SF Mono, covers a name CSS can't find. */
export const fontStack = (font: string) => `"${font}", ui-monospace, Menlo, monospace`;
/** The values each choice setting accepts, with what the settings screen calls them. */
export const choices: Record<ChoiceSetting, [value: string, label: string][]> = {
  "code.font": fonts.map((font) => [font, font]),
  "git.commitDiff": [
    ["since", "Since commit"],
    ["commit", "This commit only"],
  ],
};
export const isChoice = (key: Setting): key is ChoiceSetting => key in choices;
/** The whole numbers each numeric setting accepts, both ends included. */
export const ranges: Record<NumberSetting, [number, number]> = {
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

register("settings.toggle", () => {
  screen.shown = !screen.shown;
});

function accepts(key: Setting, value: unknown) {
  if (isChoice(key)) return choices[key].some(([choice]) => choice === value);
  const [min, max] = ranges[key];
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

const expected = (key: Setting) =>
  isChoice(key)
    ? `one of ${choices[key].map(([choice]) => choice).join(", ")}`
    : `a whole number from ${ranges[key].join(" to ")}`;

// Replies can arrive in either order: only the latest call's is applied.
let loads = 0;

export async function loadSettings() {
  const load = ++loads;
  try {
    const overrides = await api.loadSettings();
    if (load !== loads) return;
    const loaded = { ...defaults };
    const errors: string[] = [];
    for (const key of Object.keys(defaults) as Setting[]) {
      if (!(key in overrides)) continue;
      const value = overrides[key];
      if (accepts(key, value)) Object.assign(loaded, { [key]: value });
      else errors.push(`${key}: expected ${expected(key)}`);
    }
    Object.assign(settings, loaded);
    screen.overridden = Object.keys(overrides);
    settingsStatus.error = errors.join("; ");
  } catch (error) {
    if (load === loads) settingsStatus.error = String(error);
  }
}

/** Writes a setting to settings.json, or removes it there when it is the default; false when the value isn't accepted. */
export async function setSetting(key: Setting, value: number | string): Promise<boolean> {
  if (!accepts(key, value)) return false;
  if (value === defaults[key]) await resetOverride("settings", key);
  else await write(() => api.setOverride("settings", key, value));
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
  else await write(() => api.setOverride(file, command, pass ? { chord, passToTerminal: true } : chord));
}

export async function resetOverride(file: "settings" | "keybindings", key: string) {
  await write(() => api.resetOverride(file, key));
}

let writes = Promise.resolve();

// One write at a time: each rewrites the whole file, and the backend may run two at once in either order.
// The config watcher reloads what was written, so the screen and the app follow the files.
function write(writing: () => Promise<void>) {
  writes = writes.then(async () => {
    try {
      await writing();
      screen.error = "";
    } catch (error) {
      screen.error = String(error);
    }
  });
  return writes;
}

// A file changed while a shortcut was recorded, when reloads pause.
let missedChange = false;

function reload() {
  loadKeymap();
  loadSettings();
}

/** Stops recording a shortcut and loads what changed meanwhile. */
export function endRecording() {
  recording.active = false;
  if (missedChange) reload();
  missedChange = false;
}

/** Reloads settings and shortcuts when their files change, so hand edits apply without a restart. */
export async function watchConfig() {
  const path = await api.readConfigDir();
  // Watcher ids by link target: a symlinked file is edited at its target, usually outside the config dir.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- bookkeeping, nothing renders it
  const targets = new Map<string, number>();
  const watchTargets = async () => {
    const found = await api.listConfigTargets();
    for (const [target, id] of targets) {
      if (found.includes(target)) continue;
      targets.delete(target);
      await unwatchFolder(id);
    }
    for (const target of found) {
      if (targets.has(target)) continue;
      // Only the target's own folder, which may be as large as the home folder.
      targets.set(target, await reloadOnChange(parentOf(target), [target], true));
    }
  };
  // One run at a time, so a burst of changes never watches a target twice.
  let syncing = Promise.resolve();
  const sync = () => (syncing = syncing.then(watchTargets, watchTargets));
  // A change in the config dir may be a link made or repointed.
  const relink = () => void sync().catch((error) => (settingsStatus.error = String(error)));
  await reloadOnChange(path, [`${path}/settings.json`, `${path}/keybindings.json`], false, relink);
  await sync();
}

// The watched dir holds other files too, such as session.json; the dir itself means a rescan, so anything may have
// changed.
async function reloadOnChange(path: string, files: string[], shallow: boolean, also?: () => void) {
  const onChange = new Channel<string[]>();
  const reloadOn = [path, ...files];
  onChange.onmessage = (changed) => {
    if (!changed.some((file) => reloadOn.includes(file))) return;
    also?.();
    if (recording.active) missedChange = true;
    else reload();
  };
  return watchFolder(path, onChange, shallow);
}
