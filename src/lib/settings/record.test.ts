import { expect, test } from "vitest";
import { assign, groupCommands, recordable } from "./record";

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

test("commands are grouped by area in a fixed order, keeping the keymap order, unknown ones under App", () => {
  const ids = ["settings.toggle", "quickOpen.show", "terminal.toggle", "tree.up", "edit.undo", "workspace.open"];
  const more = ["mystery.run", "tab.close", "search.toggle", "file.save", "terminal.newTab"];
  expect(groupCommands([...ids, ...more])).toEqual([
    { title: "Files and tabs", ids: ["workspace.open", "tab.close", "file.save"] },
    { title: "Editing", ids: ["edit.undo"] },
    { title: "File tree", ids: ["tree.up"] },
    { title: "Terminal", ids: ["terminal.toggle", "terminal.newTab"] },
    { title: "Search", ids: ["quickOpen.show", "search.toggle"] },
    { title: "App", ids: ["settings.toggle", "mystery.run"] },
  ]);
});
