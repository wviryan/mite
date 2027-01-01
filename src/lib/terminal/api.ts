import { type Channel, invoke } from "@tauri-apps/api/core";

/** Starts a login shell in `cwd`; its output and then its exit code go to `onData`. Returns its id. */
export const ptySpawn = (
  cwd: string,
  cols: number,
  rows: number,
  onData: Channel<ArrayBuffer | { exit: number }>,
): Promise<number> => invoke<number>("pty_spawn", { cwd, cols, rows, onData });

export const ptyWrite = (id: number, data: string): Promise<void> => invoke<void>("pty_write", { id, data });

export const ptyResize = (id: number, cols: number, rows: number): Promise<void> =>
  invoke<void>("pty_resize", { id, cols, rows });

export const ptyKill = (id: number): Promise<void> => invoke<void>("pty_kill", { id });

export const isFile = (path: string): Promise<boolean> => invoke<boolean>("is_file", { path });

export const openUrl = (url: string): Promise<void> => invoke<void>("open_url", { url });
