import { Channel, invoke } from "@tauri-apps/api/core";
import { beforeEach, expect, test, vi } from "vitest";
import { startWatch } from "./watch";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), Channel: class {} }));

beforeEach(() => {
  vi.mocked(invoke).mockReset().mockResolvedValue(7);
});

test("a watch stopped before it has started is unwatched once it starts", async () => {
  const started = vi.fn();

  startWatch("/a", new Channel(), started, vi.fn())();

  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith("unwatch_folder", { id: 7 }));
  expect(started).not.toHaveBeenCalled();
});

test("a started watch stays until stopped", async () => {
  const started = vi.fn();
  const stop = startWatch("/a", new Channel(), started, vi.fn());
  await vi.waitFor(() => expect(started).toHaveBeenCalledWith(7));
  expect(invoke).not.toHaveBeenCalledWith("unwatch_folder", expect.anything());

  stop();

  expect(invoke).toHaveBeenCalledWith("unwatch_folder", { id: 7 });
});
