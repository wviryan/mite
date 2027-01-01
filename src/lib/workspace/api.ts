import { type Channel, invoke } from "@tauri-apps/api/core";

/** Reports changed paths to `onChange` until unwatched; returns the watch's id. */
export const watch = (path: string, onChange: Channel<string[]>): Promise<number> =>
  invoke<number>("watch", { path, onChange });

/** Keeps `paths` watched even where the watcher skips, such as build output. */
export const keepWatched = (id: number, paths: string[]): Promise<void> => invoke<void>("keep_watched", { id, paths });

export const unwatch = (id: number): Promise<void> => invoke<void>("unwatch", { id });
