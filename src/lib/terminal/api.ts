import { type Channel, invoke } from "@tauri-apps/api/core";

/** Starts a login shell in `cwd`; its output and then its exit code go to `onData`. Returns its id. */
export const spawnPty = (cwd: string, cols: number, rows: number, onData: Channel<ArrayBuffer | { exit: number }>) =>
  invoke<number>("spawn_pty", { cwd, cols, rows, onData });

export const writePty = (id: number, data: string) => invoke<void>("write_pty", { id, data });

/** Writes a binary string, one byte per character: xterm's mouse reports in the older encoding aren't UTF-8. */
export const writePtyBytes = (id: number, data: string) => {
  const bytes = Uint8Array.from(data, (char) => char.charCodeAt(0));
  return invoke<void>("write_pty_bytes", { id, data: bytes });
};

export const resizePty = (id: number, cols: number, rows: number) => invoke<void>("resize_pty", { id, cols, rows });

export const killPty = (id: number) => invoke<void>("kill_pty", { id });

export const checkIsFile = (path: string) => invoke<boolean>("check_is_file", { path });

export const openUrl = (url: string) => invoke<void>("open_url", { url });
