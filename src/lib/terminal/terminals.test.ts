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
