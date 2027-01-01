import { expect, test } from "vitest";
import {
  chordOf,
  commandFor,
  commandNames,
  conflicts,
  defaultKeymap,
  goesToMiteFromTerminal,
  parseChord,
  withOverrides,
} from "./keymap";

const key = (
  code: string,
  key: string,
  mods: Partial<Record<"metaKey" | "ctrlKey" | "altKey" | "shiftKey", boolean>> = {},
) => ({
  code,
  key,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
});

test("chords normalise modifier names, order and case", () => {
  expect(parseChord("shift+cmd+z")).toBe("Cmd+Shift+Z");
  expect(parseChord("Option+Control+Command+.")).toBe("Cmd+Ctrl+Alt+.");
  expect(parseChord("Ctrl+Enter")).toBe("Ctrl+Enter");
});

test("chords without a key or with an unknown modifier are rejected", () => {
  expect(() => parseChord("Cmd+Shift")).toThrow();
  expect(() => parseChord("Hyper+S")).toThrow();
  expect(() => parseChord("Cmd+S+T")).toThrow();
});

test("key events map to chords by physical key, keeping Cmd and Ctrl apart", () => {
  expect(chordOf(key("KeyS", "s", { metaKey: true }))).toBe("Cmd+S");
  expect(chordOf(key("KeyS", "s", { ctrlKey: true }))).toBe("Ctrl+S");
  expect(chordOf(key("KeyZ", "Z", { metaKey: true, shiftKey: true }))).toBe("Cmd+Shift+Z");
  expect(chordOf(key("Period", ">", { metaKey: true, shiftKey: true }))).toBe("Cmd+Shift+.");
  expect(chordOf(key("Enter", "Enter", { shiftKey: true }))).toBe("Shift+Enter");
});

test("Space and arrow presses match the chords the tree binds", () => {
  expect(chordOf(key("Space", " "))).toBe(parseChord("Space"));
  expect(chordOf(key("ArrowUp", "ArrowUp", { shiftKey: true }))).toBe("Shift+ArrowUp");
  expect(chordOf(key("ArrowDown", "ArrowDown", { metaKey: true }))).toBe("Cmd+ArrowDown");
});

test("a lone modifier press is no chord", () => {
  expect(chordOf(key("MetaLeft", "Meta", { metaKey: true }))).toBeNull();
});

test("overrides replace the default chord of their command and keep the rest", () => {
  const { keymap, errors } = withOverrides({ "file.save": "Cmd+S", "edit.undo": "Cmd+Z" }, { "file.save": "ctrl+s" });

  expect(keymap).toEqual({ "file.save": "Ctrl+S", "edit.undo": "Cmd+Z" });
  expect(errors).toEqual([]);
  expect(commandFor(keymap, "Ctrl+S")).toBe("file.save");
  expect(commandFor(keymap, "Cmd+S")).toBeUndefined();
});

test("an invalid override is reported and its command keeps the default", () => {
  const { keymap, errors } = withOverrides({ "file.save": "Cmd+S" }, { "file.save": "Cmd+" });

  expect(keymap).toEqual({ "file.save": "Cmd+S" });
  expect(errors).toHaveLength(1);
});

test("conflicts list chords bound to more than one command", () => {
  const keymap = { "file.save": "Cmd+S", "edit.redo": "Cmd+S", "edit.undo": "Cmd+Z" };

  expect(conflicts(keymap)).toEqual([{ chord: "Cmd+S", commands: ["file.save", "edit.redo"] }]);
});

test("an override object sets the chord and can pass it through to the terminal", () => {
  const { keymap, passToTerminal, errors } = withOverrides(
    { "file.save": "Cmd+S", "edit.undo": "Cmd+Z" },
    { "file.save": { chord: "cmd+k", passToTerminal: true }, "edit.undo": { chord: "Cmd+U" } },
  );

  expect(keymap).toEqual({ "file.save": "Cmd+K", "edit.undo": "Cmd+U" });
  expect([...passToTerminal]).toEqual(["file.save"]);
  expect(errors).toEqual([]);
});

test("in a terminal only Cmd chords go to mite, unless their binding passes them through", () => {
  const pass = new Set(["edit.redo"]);

  expect(goesToMiteFromTerminal("Cmd+S", "file.save", pass)).toBe(true);
  expect(goesToMiteFromTerminal("Ctrl+R", "file.save", pass)).toBe(false);
  expect(goesToMiteFromTerminal("Alt+F", "file.save", pass)).toBe(false);
  expect(goesToMiteFromTerminal("Cmd+Shift+Z", "edit.redo", pass)).toBe(false);
});

test("an empty override unbinds its command", () => {
  const { keymap, errors } = withOverrides({ "file.save": "Cmd+S", "edit.undo": "Cmd+Z" }, { "file.save": "" });

  expect(keymap).toEqual({ "edit.undo": "Cmd+Z" });
  expect(errors).toEqual([]);
});

test("every command has a name for the settings screen", () => {
  expect(Object.keys(commandNames)).toEqual(Object.keys(defaultKeymap));
});

test("Cmd+K clears the terminal by default", () => {
  expect(commandFor(defaultKeymap, "Cmd+K")).toBe("terminal.clear");
});

test("Cmd+F finds in the terminal by default", () => {
  expect(commandFor(defaultKeymap, "Cmd+F")).toBe("terminal.find");
});
