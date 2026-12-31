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
