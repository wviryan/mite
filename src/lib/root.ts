import { invoke } from "@tauri-apps/api/core";

/** The workspace folder, asked for once at startup and shared by the tree and the terminals; null when none was picked. */
export const rootPath: Promise<string | null> = invoke<string | null>("get_root");
