import { invoke } from "@tauri-apps/api/core";

/** The folder given on the command line, opened at startup; null without one. */
export const readInitialRoot = invoke<string | null>("read_initial_root");

/** Asks for a folder in a dialog; null when cancelled. */
export const pickFolder = () => invoke<string | null>("pick_folder");

/** The folders among `paths`. */
export const filterFolders = (paths: string[]) => invoke<string[]>("filter_folders", { paths });

/** Copies the files and folders at `paths` into the folder `dir`. */
export const copyInto = (paths: string[], dir: string) => invoke<void>("copy_into", { paths, dir });

export const quitApp = () => invoke<void>("quit_app");
