import { invoke } from "@tauri-apps/api/core";
import type { Entry } from "./entry";

export const listDir = (path: string): Promise<Entry[]> => invoke<Entry[]>("list_dir", { path });

/** Renames or moves `from` to `to`, refusing to replace anything already there. */
export const renamePath = (from: string, to: string): Promise<void> => invoke<void>("rename_path", { from, to });

export const createFile = (path: string): Promise<void> => invoke<void>("create_file", { path });

export const createDir = (path: string): Promise<void> => invoke<void>("create_dir", { path });

export const trashPaths = (paths: string[]): Promise<void> => invoke<void>("trash_paths", { paths });

/** Shows `path` selected in a Finder window. */
export const revealPath = (path: string): Promise<void> => invoke<void>("reveal_path", { path });

export const copyText = (text: string): Promise<void> => invoke<void>("copy_text", { text });
