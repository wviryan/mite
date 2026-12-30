import { invoke } from "@tauri-apps/api/core";
import { beforeEach, expect, test, vi } from "vitest";
import { dispatchKey, recording } from "../keys/bindings.svelte";
import { register } from "../keys/commands";
import { loadSettings, settings, settingsStatus, watchConfig } from "./settings.svelte";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
  Channel: class {
    onmessage: (paths: string[]) => void = () => {};
  },
}));

let overrides: Record<string, unknown> = {};
let onChange: (paths: string[]) => void;

beforeEach(() => {
  overrides = {};
  recording.active = false;
  vi.mocked(invoke).mockReset();
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === "watch") onChange = (args as { onChange: { onmessage: typeof onChange } }).onChange.onmessage;
    if (command === "config_dir") return "/config";
    return command === "load_settings" ? overrides : {};
  });
});

test("an override replaces its default and a removed one brings the default back", async () => {
  overrides = { "editor.fontSize": 18 };
  await loadSettings();
  expect({ ...settings }).toEqual({ "editor.fontSize": 18, "editor.tabWidth": 2, "terminal.fontSize": 13 });

  overrides = {};
  await loadSettings();
  expect(settings["editor.fontSize"]).toBe(13);
  expect(settingsStatus.error).toBe("");
});

test("a bad value falls back to the default and is reported", async () => {
  overrides = { "editor.fontSize": "big", "editor.tabWidth": 17, "terminal.fontSize": 72 };

  await loadSettings();

  expect({ ...settings }).toEqual({ "editor.fontSize": 13, "editor.tabWidth": 2, "terminal.fontSize": 72 });
  expect(settingsStatus.error).toContain("editor.fontSize");
  expect(settingsStatus.error).toContain("editor.tabWidth");
  expect(settingsStatus.error).not.toContain("terminal.fontSize");
});

test("a change in the config dir reloads settings and shortcuts, but not while a shortcut is recorded", async () => {
  await watchConfig();
  expect(invoke).toHaveBeenCalledWith("watch", expect.objectContaining({ path: "/config" }));
  vi.mocked(invoke).mockClear();

  recording.active = true;
  onChange(["/config/settings.json"]);
  expect(invoke).not.toHaveBeenCalled();

  recording.active = false;
  onChange(["/config/settings.json"]);
  expect(invoke).toHaveBeenCalledWith("load_settings");
  expect(invoke).toHaveBeenCalledWith("load_keymap");
});

test("shortcuts don't run while one is recorded", () => {
  vi.stubGlobal("Element", class {});
  const run = vi.fn();
  const unregister = register("file.save", run);
  const press = { code: "KeyS", key: "s", metaKey: true, preventDefault() {}, stopPropagation() {} };

  recording.active = true;
  dispatchKey(press as unknown as KeyboardEvent);
  expect(run).not.toHaveBeenCalled();

  recording.active = false;
  dispatchKey(press as unknown as KeyboardEvent);
  expect(run).toHaveBeenCalledOnce();
  unregister();
  vi.unstubAllGlobals();
});
