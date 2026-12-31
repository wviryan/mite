import { expect, test } from "vitest";
import { register, runCommand } from "./commands";

test("a command that declines leaves its key to whoever else wants it", () => {
  const unregister = register("tree.up", () => false);

  expect(runCommand("tree.up")).toBe(false);
  unregister();
});
