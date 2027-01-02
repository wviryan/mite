import { invoke } from "@tauri-apps/api/core";
import { expect, test, vi } from "vitest";
import { writePtyBytes } from "./api";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

test("a binary mouse report reaches the shell as one byte per character", async () => {
  // A click past column 95: its coordinate byte isn't valid UTF-8 on its own.
  await writePtyBytes(3, "\x1b[M \xc8!");

  expect(invoke).toHaveBeenCalledWith("write_pty_bytes", { id: 3, data: new Uint8Array([27, 91, 77, 32, 200, 33]) });
});
