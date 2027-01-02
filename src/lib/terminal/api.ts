import { type Channel, invoke } from "@tauri-apps/api/core";

/** Starts a login shell in `cwd`; its output and then its exit code go to `onData`. Returns its id. */
export const spawnPty = (
  cwd: string,
  cols: number,
  rows: number,
  onData: Channel<ArrayBuffer | { exit: number }>,
): Promise<number> => invoke<number>("spawn_pty", { cwd, cols, rows, onData });

export const writePty = (id: number, data: string): Promise<void> => invoke<void>("write_pty", { id, data });

/** Writes a binary string, one byte per character: xterm's mouse reports in the older encoding aren't UTF-8. */
export const writePtyBytes = (id: number, data: string): Promise<void> =>
  invoke<void>("write_pty_bytes", { id, data: Uint8Array.from(data, (char) => char.charCodeAt(0)) });

export const resizePty = (id: number, cols: number, rows: number): Promise<void> =>
  invoke<void>("resize_pty", { id, cols, rows });

export const killPty = (id: number): Promise<void> => invoke<void>("kill_pty", { id });

export const checkIsFile = (path: string): Promise<boolean> => invoke<boolean>("check_is_file", { path });

export const openUrl = (url: string): Promise<void> => invoke<void>("open_url", { url });
