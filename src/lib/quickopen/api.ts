import { invoke } from "@tauri-apps/api/core";

/** Every file under `path` that the ignore rules keep. */
export const listFiles = (path: string): Promise<string[]> => invoke<string[]>("list_files", { path });
