import { invoke } from "@tauri-apps/api/core";

/** The overrides of settings.json. */
export const loadSettings = () => invoke<Record<string, unknown>>("load_settings");

export const setOverride = (file: "settings" | "keybindings", key: string, value: unknown) =>
  invoke<void>("set_override", { file, key, value });

export const resetOverride = (file: "settings" | "keybindings", key: string) =>
  invoke<void>("reset_override", { file, key });

export const readConfigDir = () => invoke<string>("read_config_dir");

/** The files that symlinked config files point to. */
export const listConfigTargets = () => invoke<string[]>("list_config_targets");
