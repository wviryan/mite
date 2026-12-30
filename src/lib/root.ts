import { invoke } from "@tauri-apps/api/core";

/** The folder opened at startup, asked for once; null when none was picked. */
export const rootPath: Promise<string | null> = invoke<string | null>("get_root");
