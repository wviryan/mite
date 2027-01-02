import { type Channel, invoke } from "@tauri-apps/api/core";

/** Reports changed paths to `onChange` until unwatched; returns the watch's id. A `shallow` one skips subfolders. */
export const watchFolder = (path: string, onChange: Channel<string[]>, shallow?: boolean) =>
  invoke<number>("watch_folder", { path, shallow, onChange });

/** Whether a change to `paths` under `root` can change the git colors: not when git ignores them all. */
export const affectsGit = (root: string, paths: string[]) => invoke<boolean>("affects_git", { root, paths });

/** Keeps `paths` watched even where the watcher skips, such as build output. */
export const keepWatched = (id: number, paths: string[]) => invoke<void>("keep_watched", { id, paths });

export const unwatchFolder = (id: number) => invoke<void>("unwatch_folder", { id });
