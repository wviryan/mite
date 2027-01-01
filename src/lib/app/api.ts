import { invoke } from "@tauri-apps/api/core";

/** The folder given on the command line, opened at startup; null without one. */
export const readInitialRoot: Promise<string | null> = invoke<string | null>("read_initial_root");

/** Asks for a folder in a dialog; null when cancelled. */
export const pickFolder = (): Promise<string | null> => invoke<string | null>("pick_folder");

/** The folders among `paths`. */
export const filterFolders = (paths: string[]): Promise<string[]> => invoke<string[]>("filter_folders", { paths });

/** Copies the files and folders at `paths` into the folder `dir`. */
export const copyInto = (paths: string[], dir: string): Promise<void> => invoke<void>("copy_into", { paths, dir });

export const quitApp = (): Promise<void> => invoke<void>("quit_app");
