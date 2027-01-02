import { type Channel, invoke } from "@tauri-apps/api/core";

/** Starts a login shell in `cwd`; its output and then its exit code go to `onData`. Returns its id. */
export const spawnPty = (cwd: string, cols: number, rows: number, onData: Channel<ArrayBuffer | { exit: number }>) =>
  invoke<number>("spawn_pty", { cwd, cols, rows, onData });

export const writePty = (id: number, data: string) => invoke<void>("write_pty", { id, data });

export const resizePty = (id: number, cols: number, rows: number) => invoke<void>("resize_pty", { id, cols, rows });

export const killPty = (id: number) => invoke<void>("kill_pty", { id });

export const checkIsFile = (path: string) => invoke<boolean>("check_is_file", { path });

export const openUrl = (url: string) => invoke<void>("open_url", { url });
