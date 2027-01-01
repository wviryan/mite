import { type Channel, invoke } from "@tauri-apps/api/core";
import type { FileMatches, Options, Summary } from "./search.svelte";

export const search = (
  id: number,
  path: string,
  query: string,
  options: Options,
  onMatch: Channel<FileMatches[]>,
): Promise<Summary> => invoke<Summary>("search", { id, path, query, options, onMatch });

export const cancelSearch = (id: number): Promise<void> => invoke<void>("cancel_search", { id });

export const askReplace = (matches: number, files: number): Promise<boolean> =>
  invoke<boolean>("ask_replace", { matches, files });

export const replaceInText = (
  text: string,
  query: string,
  options: Options,
  replacement: string,
): Promise<{ text: string; count: number }> =>
  invoke<{ text: string; count: number }>("replace_in_text", { text, query, options, replacement });

export const replaceInFiles = (paths: string[], query: string, options: Options, replacement: string): Promise<void> =>
  invoke<void>("replace_in_files", { paths, query, options, replacement });
