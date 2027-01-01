import { invoke } from "@tauri-apps/api/core";
import type { Override } from "./keymap";

/** The overrides of keybindings.json. */
export const loadKeymap = (): Promise<Record<string, Override>> => invoke<Record<string, Override>>("load_keymap");
