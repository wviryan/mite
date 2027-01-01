import { invoke } from "@tauri-apps/api/core";

/** The overrides of settings.json. */
export const loadSettings = (): Promise<Record<string, unknown>> => invoke<Record<string, unknown>>("load_settings");

export const setOverride = (file: "settings" | "keybindings", key: string, value: unknown): Promise<void> =>
  invoke<void>("set_override", { file, key, value });

export const resetOverride = (file: "settings" | "keybindings", key: string): Promise<void> =>
  invoke<void>("reset_override", { file, key });

export const configDir = (): Promise<string> => invoke<string>("config_dir");

/** The files that symlinked config files point to. */
export const configTargets = (): Promise<string[]> => invoke<string[]>("config_targets");
