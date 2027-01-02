import { expect, test } from "vitest";
import { Terminals } from "./terminals.svelte";

test("new terminals get focus and closing the active one focuses its right neighbour, else its left one", () => {
  const terminals = new Terminals();
  terminals.add();
  terminals.add();
  terminals.add();
  const [first, second, third] = terminals.list.map((t) => t.key);

  expect(terminals.activeKey).toBe(third);
  terminals.focus(second);
  terminals.close(second);
  expect(terminals.activeKey).toBe(third);
  terminals.close(third);
  expect(terminals.activeKey).toBe(first);
  terminals.close(first);
  expect(terminals.activeKey).toBeNull();
});

test("toggling shows the terminals, opening one on the first toggle, and closing the last one shows the editor", () => {
  const terminals = new Terminals();
  terminals.toggle();
  expect(terminals.shown).toBe(true);
  expect(terminals.list).toHaveLength(1);

  terminals.toggle();
  expect(terminals.shown).toBe(false);
  terminals.toggle();
  expect(terminals.list).toHaveLength(1);

  terminals.close(terminals.list[0].key);
  expect(terminals.shown).toBe(false);
});

test("a new terminal tab shows the terminals", () => {
  const terminals = new Terminals();
  terminals.add();
  expect(terminals.shown).toBe(true);
});

test("a terminal tab opened in a folder keeps that folder; one opened without stays unset", () => {
  const terminals = new Terminals();
  terminals.add("/a/src");
  expect(terminals.list.find((t) => t.key === terminals.activeKey)?.cwd).toBe("/a/src");
  terminals.add();
  expect(terminals.list.find((t) => t.key === terminals.activeKey)?.cwd).toBeUndefined();
});

test("a tab takes the program's title and falls back to Terminal N when it is cleared", () => {
  const terminals = new Terminals();
  terminals.add();
  const [{ key, title }] = terminals.list;

  terminals.rename(key, "claude");
  expect(terminals.list[0].title).toBe("claude");
  terminals.rename(key, "");
  expect(terminals.list[0].title).toBe(title);
});

test("a ring marks its tab until that tab is seen", () => {
  const terminals = new Terminals();
  terminals.add();
  terminals.add();
  const [first] = terminals.list.map((t) => t.key);

  terminals.ring(first);
  terminals.seen();
  expect(terminals.list.map((t) => t.rang)).toEqual([true, false]);

  terminals.focus(first);
  terminals.seen();
  expect(terminals.list[0].rang).toBe(false);
});

test("a program's leading status symbol becomes the tab's mark and leaves the title", () => {
  const terminals = new Terminals();
  terminals.add();
  const [tab] = terminals.list;

  terminals.rename(tab.key, "✳ Claude Code");
  expect([tab.status, tab.title]).toEqual(["idle", "Claude Code"]);
  terminals.rename(tab.key, "⠐ Fix the tabs");
  expect([tab.status, tab.title]).toEqual(["working", "Fix the tabs"]);
  terminals.rename(tab.key, "vim ✳");
  expect([tab.status, tab.title]).toEqual([undefined, "vim ✳"]);
});
