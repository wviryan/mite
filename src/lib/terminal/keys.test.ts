import { expect, test } from "vitest";
import { keySequence } from "./keys";

const press = (key: string, mods: Partial<Record<"metaKey" | "ctrlKey" | "altKey" | "shiftKey", boolean>> = {}) => ({
  key,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
});

test("Cmd+Backspace clears the line and Shift+Enter adds one; other presses stay xterm's", () => {
  expect(keySequence(press("Backspace", { metaKey: true }))).toBe("\x15");
  expect(keySequence(press("Enter", { shiftKey: true }))).toBe("\x1b\r");
  expect(keySequence(press("Backspace"))).toBeUndefined();
  expect(keySequence(press("Backspace", { metaKey: true, altKey: true }))).toBeUndefined();
  expect(keySequence(press("Enter"))).toBeUndefined();
});
