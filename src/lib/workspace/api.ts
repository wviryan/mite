import { type Channel, invoke } from "@tauri-apps/api/core";

/** Reports changed paths to `onChange` until unwatched; returns the watch's id. A `shallow` one skips subfolders. */
export const watchFolder = (path: string, onChange: Channel<string[]>, shallow?: boolean): Promise<number> =>
  invoke<number>("watch_folder", { path, shallow, onChange });

/** Keeps `paths` watched even where the watcher skips, such as build output. */
export const keepWatched = (id: number, paths: string[]): Promise<void> => invoke<void>("keep_watched", { id, paths });

export const unwatchFolder = (id: number): Promise<void> => invoke<void>("unwatch_folder", { id });
