import { invoke } from "@tauri-apps/api/core";

/** The folder given on the command line, opened at startup; null without one. */
export const initialRoot: Promise<string | null> = invoke<string | null>("initial_root");

/** Asks for a folder in a dialog; null when cancelled. */
export const pickFolder = (): Promise<string | null> => invoke<string | null>("pick_folder");

/** The folders among `paths`. */
export const folders = (paths: string[]): Promise<string[]> => invoke<string[]>("folders", { paths });

/** Copies the files and folders at `paths` into the folder `dir`. */
export const copyInto = (paths: string[], dir: string): Promise<void> => invoke<void>("copy_into", { paths, dir });

export const quit = (): Promise<void> => invoke<void>("quit");
