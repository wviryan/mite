import { expect, test } from "vitest";
import { assign, recordable } from "./record";

const keymap = { "file.save": "Cmd+S", "edit.undo": "Cmd+Z" };

test("a free chord is written for its command only", () => {
  expect(assign(keymap, "file.save", "Cmd+K")).toEqual({ "file.save": "Cmd+K" });
});

test("a taken chord unbinds the command that held it", () => {
  expect(assign(keymap, "file.save", "Cmd+Z")).toEqual({ "file.save": "Cmd+Z", "edit.undo": "" });
});

test("a chord that would swallow typing is not recorded", () => {
  expect(["A", "Shift+A", "Enter", "Tab"].filter(recordable)).toEqual([]);
  expect(["Cmd+A", "Ctrl+Tab", "Alt+Enter", "F5"].filter(recordable)).toHaveLength(4);
});
