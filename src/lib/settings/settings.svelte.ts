import { Channel, invoke } from "@tauri-apps/api/core";
import { loadKeymap, recording } from "../keys/bindings.svelte";

const defaults = { "editor.fontSize": 13, "editor.tabWidth": 2, "terminal.fontSize": 13 };
/** The whole numbers each setting accepts, both ends included. */
const ranges: Record<keyof typeof defaults, [number, number]> = {
  "editor.fontSize": [6, 72],
  "editor.tabWidth": [1, 16],
  "terminal.fontSize": [6, 72],
};

/** The active settings: the defaults with the valid overrides of settings.json. */
export const settings = $state({ ...defaults });
/** Problems in settings.json (bad JSON, bad values), shown until the next load. */
export const settingsStatus = $state({ error: "" });

export async function loadSettings() {
  try {
    const overrides = await invoke<Record<string, unknown>>("load_settings");
    const loaded = { ...defaults };
    const errors: string[] = [];
    for (const key of Object.keys(ranges) as (keyof typeof defaults)[]) {
      if (!(key in overrides)) continue;
      const value = overrides[key];
      const [min, max] = ranges[key];
      if (typeof value === "number" && Number.isInteger(value) && value >= min && value <= max) loaded[key] = value;
      else errors.push(`${key}: expected a whole number from ${min} to ${max}`);
    }
    Object.assign(settings, loaded);
    settingsStatus.error = errors.join("; ");
  } catch (error) {
    settingsStatus.error = String(error);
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
