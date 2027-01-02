import { invoke } from "@tauri-apps/api/core";

export const readFile = (path: string): Promise<string> => invoke<string>("read_file", { path });

export const writeFile = (path: string, contents: string): Promise<void> =>
  invoke<void>("write_file", { path, contents });

/** The size of the file in bytes. */
export const readFileSize = (path: string): Promise<number> => invoke<number>("read_file_size", { path });

export const checkPathExists = (path: string): Promise<boolean> => invoke<boolean>("check_path_exists", { path });

/** The text of `file` at revision `base` of the repository holding `path`; null when it has none there. */
export const readBaseText = (path: string, file: string, base: string): Promise<string | null> =>
  invoke<string | null>("read_base_text", { path, file, base });

/** The numbers, from 1, of the lines of `contents`, the editor's text of `file` under `path`, that the commit with the
 *  full hash `commit` last wrote. */
export const listCommitLines = (path: string, file: string, commit: string, contents: string): Promise<number[]> =>
  invoke<number[]>("list_commit_lines", { path, file, commit, contents });

/** Whether to open a large file anyway. */
export const askLarge = (name: string, megabytes: number): Promise<boolean> =>
  invoke<boolean>("ask_large", { name, megabytes });

/** Whether to reload a file changed on disk, dropping the edits. */
export const askReload = (name: string): Promise<boolean> => invoke<boolean>("ask_reload", { name });

/** Whether to save over a file changed on disk. */
export const askOverwrite = (name: string): Promise<boolean> => invoke<boolean>("ask_overwrite", { name });

/** What to do with the unsaved files before they close. */
export const askUnsaved = (names: string[]): Promise<"save" | "discard" | "cancel"> =>
  invoke<"save" | "discard" | "cancel">("ask_unsaved", { names });
