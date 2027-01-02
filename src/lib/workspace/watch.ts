import type { Channel } from "@tauri-apps/api/core";
import { unwatchFolder, watchFolder } from "./api";

/** Watches the folder at `path`; the returned stop also ends a watch that has not started yet. */
export function startWatch(
  path: string,
  onChange: Channel<string[]>,
  onStarted: (id: number) => void,
  onError: (error: unknown) => void,
): () => void {
  let id: number | undefined;
  let stopped = false;
  watchFolder(path, onChange)
    .then((started) => {
      id = started;
      if (stopped) unwatchFolder(id);
      else onStarted(id);
    })
    .catch(onError);
  return () => {
    stopped = true;
    if (id !== undefined) unwatchFolder(id);
  };
}
