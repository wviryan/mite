import { invoke } from "@tauri-apps/api/core";

export const readFile = (path: string) => invoke<string>("read_file", { path });

export const writeFile = (path: string, contents: string) => invoke<void>("write_file", { path, contents });

/** The size of the file in bytes. */
export const readFileSize = (path: string) => invoke<number>("read_file_size", { path });

/** A mark of the file's size and modification time, which changes whenever the file is written. */
export const readFileStamp = (path: string) => invoke<string>("read_file_stamp", { path });

/** Whether the file holds no text. */
export const checkIsBinary = (path: string) => invoke<boolean>("check_is_binary", { path });

/** Whether the file starts with the PDF signature, so the webview gets it as a PDF rather than a page. */
export const checkIsPdf = (path: string) => invoke<boolean>("check_is_pdf", { path });

/** Opens the file in its default app. */
export const openPath = (path: string) => invoke<void>("open_path", { path });

/** Lets the webview load these files by their asset URL: only existing media files, and only those within the folder
 *  `inside` when given. */
export const allowAsset = (paths: string[], inside?: string) => invoke<void>("allow_asset", { paths, inside });

export const checkPathExists = (path: string) => invoke<boolean>("check_path_exists", { path });

/** The text of `file` at revision `base` of the repository holding `path`; null when it has none there. */
export const readBaseText = (path: string, file: string, base: string) =>
  invoke<string | null>("read_base_text", { path, file, base });

/** Whether `file` under `path` holds no text at revision `base`; false when it has none there. */
export const checkBaseIsBinary = (path: string, file: string, base: string) =>
  invoke<boolean>("check_base_is_binary", { path, file, base });

/** The numbers, from 1, of the lines of `contents`, the editor's text of `file` under `path`, that the commit with the
 *  full hash `commit` last wrote. */
export const listCommitLines = (path: string, file: string, commit: string, contents: string): Promise<number[]> =>
  invoke<number[]>("list_commit_lines", { path, file, commit, contents });

/** Whether to open a large file anyway. */
export const askLarge = (name: string, megabytes: number) => invoke<boolean>("ask_large", { name, megabytes });

/** Whether to reload a file changed on disk, dropping the edits. */
export const askReload = (name: string) => invoke<boolean>("ask_reload", { name });

/** Whether to save over a file changed on disk. */
export const askOverwrite = (name: string) => invoke<boolean>("ask_overwrite", { name });

/** What to do with the unsaved files before they close. */
export const askUnsaved = (names: string[]) => invoke<"save" | "discard" | "cancel">("ask_unsaved", { names });
