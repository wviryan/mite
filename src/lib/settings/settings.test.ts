import { invoke } from "@tauri-apps/api/core";
import { beforeEach, expect, test, vi } from "vitest";
import { dispatchKey, keymapStatus, loadKeymap, recording, shortcuts } from "../keys/bindings.svelte";
import { register, runCommand } from "../keys/commands";
import {
  endRecording,
  loadSettings,
  passThrough,
  screen,
  setSetting,
  settings,
  settingsStatus,
  watchConfig,
} from "./settings.svelte";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
  Channel: class {
    onmessage: (paths: string[]) => void = () => {};
  },
}));

const untouched = {
  "code.font": "Lilex",
  "editor.fontSize": 15,
  "editor.tabWidth": 2,
  "terminal.fontSize": 15,
  "git.commitDiff": "since",
};

let overrides: Record<string, unknown> = {};
let onChange: (paths: string[]) => void;

beforeEach(() => {
  overrides = {};
  recording.active = false;
  vi.mocked(invoke).mockReset();
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === "watch_folder")
      onChange = (args as { onChange: { onmessage: typeof onChange } }).onChange.onmessage;
    if (command === "read_config_dir") return "/config";
    if (command === "list_config_targets") return [];
    return command === "load_settings" ? overrides : {};
  });
});

test("an override replaces its default and a removed one brings the default back", async () => {
  overrides = { "editor.fontSize": 18 };
  await loadSettings();
  expect({ ...settings }).toEqual({ ...untouched, "editor.fontSize": 18 });

  overrides = {};
  await loadSettings();
  expect(settings["editor.fontSize"]).toBe(15);
  expect(settingsStatus.error).toBe("");
});

test("a bad value falls back to the default and is reported", async () => {
  overrides = { "editor.fontSize": "big", "editor.tabWidth": 17, "terminal.fontSize": 72 };

  await loadSettings();

  expect({ ...settings }).toEqual({ ...untouched, "terminal.fontSize": 72 });
  expect(settingsStatus.error).toContain("editor.fontSize");
  expect(settingsStatus.error).toContain("editor.tabWidth");
  expect(settingsStatus.error).not.toContain("terminal.fontSize");
});

test("the font is one of the listed ones, else the default with a report", async () => {
  overrides = { "code.font": "Menlo" };
  await loadSettings();
  expect(settings["code.font"]).toBe("Menlo");

  overrides = { "code.font": "Wingdings" };
  await loadSettings();
  expect(settings["code.font"]).toBe("Lilex");
  expect(settingsStatus.error).toContain("code.font");

  await setSetting("code.font", "Monaco");
  expect(invoke).toHaveBeenLastCalledWith("set_override", { file: "settings", key: "code.font", value: "Monaco" });
});

test("the commit diff mode is since or commit, else since with a report", async () => {
  overrides = { "git.commitDiff": "commit" };
  await loadSettings();
  expect(settings["git.commitDiff"]).toBe("commit");

  overrides = { "git.commitDiff": "both" };
  await loadSettings();
  expect(settings["git.commitDiff"]).toBe("since");
  expect(settingsStatus.error).toContain("git.commitDiff: expected one of since, commit");
});

test("a change to the settings or shortcuts file reloads both, but not while a shortcut is recorded", async () => {
  await watchConfig();
  expect(invoke).toHaveBeenCalledWith("watch_folder", expect.objectContaining({ path: "/config" }));
  vi.mocked(invoke).mockClear();

  recording.active = true;
  onChange(["/config/settings.json"]);
  expect(invoke).not.toHaveBeenCalled();

  recording.active = false;
  onChange(["/config/settings.json"]);
  expect(invoke).toHaveBeenCalledWith("load_settings");
  expect(invoke).toHaveBeenCalledWith("load_keymap");
});

test("only the settings and shortcuts files, or a rescan of the config dir, cause a reload", async () => {
  await watchConfig();
  vi.mocked(invoke).mockClear();

  onChange(["/config/session.json", "/config/session.json.tmp"]);
  expect(invoke).not.toHaveBeenCalled();

  for (const path of ["/config/settings.json", "/config/keybindings.json", "/config"]) {
    onChange(["/config/session.json", path]);
    expect(invoke, path).toHaveBeenCalledWith("load_settings");
    expect(invoke, path).toHaveBeenCalledWith("load_keymap");
    vi.mocked(invoke).mockClear();
  }
});

test("an edit at a symlinked file's target, or a rescan of its folder, causes a reload", async () => {
  const watched: Record<string, typeof onChange> = {};
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === "read_config_dir") return "/config";
    if (command === "list_config_targets") return ["/dotfiles/mite.json"];
    if (command === "watch_folder") {
      const { path, onChange } = args as { path: string; onChange: { onmessage: (paths: string[]) => void } };
      watched[path] = onChange.onmessage;
    }
    return {};
  });
  await watchConfig();
  expect(Object.keys(watched)).toEqual(["/config", "/dotfiles"]);
  // Only the target's own folder: it may be as large as the home folder.
  expect(invoke).toHaveBeenCalledWith("watch_folder", expect.objectContaining({ path: "/dotfiles", shallow: true }));
  vi.mocked(invoke).mockClear();

  watched["/dotfiles"](["/dotfiles/other.json"]);
  expect(invoke).not.toHaveBeenCalled();

  for (const path of ["/dotfiles/mite.json", "/dotfiles"]) {
    watched["/dotfiles"]([path]);
    expect(invoke, path).toHaveBeenCalledWith("load_settings");
    expect(invoke, path).toHaveBeenCalledWith("load_keymap");
    vi.mocked(invoke).mockClear();
  }
});

test("a link made or repointed while running moves the watch to its new target", async () => {
  let targets: string[] = [];
  let ids = 0;
  const watched: Record<string, typeof onChange> = {};
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === "read_config_dir") return "/config";
    if (command === "list_config_targets") return targets;
    if (command !== "watch_folder") return {};
    const { path, onChange } = args as { path: string; onChange: { onmessage: (paths: string[]) => void } };
    watched[path] = onChange.onmessage;
    return ++ids;
  });
  await watchConfig();

  targets = ["/a/mite.json"];
  watched["/config"](["/config/settings.json"]);
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith("watch_folder", expect.objectContaining({ path: "/a" })));

  targets = ["/b/mite.json"];
  watched["/config"](["/config/settings.json"]);
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith("watch_folder", expect.objectContaining({ path: "/b" })));
  expect(invoke).toHaveBeenCalledWith("unwatch_folder", { id: 2 });
});

test("a change made while a shortcut is recorded is loaded when recording ends, once", async () => {
  await watchConfig();
  recording.active = true;
  onChange(["/config/settings.json"]);
  vi.mocked(invoke).mockClear();

  endRecording();
  expect(recording.active).toBe(false);
  expect(invoke).toHaveBeenCalledWith("load_settings");
  expect(invoke).toHaveBeenCalledWith("load_keymap");

  vi.mocked(invoke).mockClear();
  recording.active = true;
  endRecording();
  expect(invoke).not.toHaveBeenCalled();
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

test("the settings command shows the screen and hides it again", () => {
  runCommand("settings.toggle");
  expect(screen.shown).toBe(true);
  expect(runCommand("settings.toggle")).toBe(true);
  expect(screen.shown).toBe(false);
});

test("the screen writes only overrides: a default value resets, an out of range one is refused", async () => {
  await setSetting("editor.fontSize", 18);
  expect(invoke).toHaveBeenLastCalledWith("set_override", { file: "settings", key: "editor.fontSize", value: 18 });

  await setSetting("editor.fontSize", 15);
  expect(invoke).toHaveBeenLastCalledWith("reset_override", { file: "settings", key: "editor.fontSize" });

  vi.mocked(invoke).mockClear();
  expect(await setSetting("editor.fontSize", 100)).toBe(false);
  expect(invoke).not.toHaveBeenCalled();
});

test("the terminal box writes the chord with passToTerminal, and unticking it on a default chord resets", async () => {
  const file = "keybindings";

  await passThrough("file.save", true);
  const value = { chord: "Cmd+S", passToTerminal: true };
  expect(invoke).toHaveBeenLastCalledWith("set_override", { file, key: "file.save", value });

  await passThrough("file.save", false);
  expect(invoke).toHaveBeenLastCalledWith("reset_override", { file, key: "file.save" });
});

test("a setting is written only after the one before it, so the last change wins", async () => {
  let finish!: () => void;
  vi.mocked(invoke).mockImplementationOnce(() => new Promise<void>((resolve) => (finish = resolve)));

  const first = setSetting("editor.fontSize", 18);
  const second = setSetting("editor.fontSize", 19);
  await vi.waitFor(() => expect(invoke).toHaveBeenCalled());
  expect(invoke).toHaveBeenCalledOnce();

  finish();
  await Promise.all([first, second]);
  expect(invoke).toHaveBeenLastCalledWith("set_override", { file: "settings", key: "editor.fontSize", value: 19 });
});

test("a reload's reply that arrives after a newer one's is ignored", async () => {
  const replies: { resolve: (value: unknown) => void; reject: (error: Error) => void }[] = [];
  vi.mocked(invoke).mockImplementation(() => new Promise((resolve, reject) => replies.push({ resolve, reject })));

  const older = [loadSettings(), loadKeymap()];
  const newer = [loadSettings(), loadKeymap()];
  replies[2].resolve({ "editor.fontSize": 20 });
  replies[3].resolve({ "file.save": "Cmd+Alt+S" });
  await Promise.all(newer);
  replies[0].resolve({ "editor.fontSize": 18 });
  replies[1].reject(new Error("older"));
  await Promise.all(older);

  expect(settings["editor.fontSize"]).toBe(20);
  expect(shortcuts.keymap["file.save"]).toBe("Cmd+Alt+S");
  expect(keymapStatus.error).toBe("");
});
