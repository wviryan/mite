import { invoke } from "@tauri-apps/api/core";

/** The folder given on the command line, opened at startup; null without one. */
export const initialRoot: Promise<string | null> = invoke<string | null>("initial_root");

/** Asks for a folder in a dialog; null when cancelled. */
export const pickFolder = (): Promise<string | null> => invoke<string | null>("pick_folder");
