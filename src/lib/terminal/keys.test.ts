import { expect, test } from "vitest";
import { keySequence, scrollEnd } from "./keys";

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

test("Cmd+Left/Right go to the line's ends, Option+Left/Right move by word and Option+Delete deletes one", () => {
  expect(keySequence(press("ArrowLeft", { metaKey: true }))).toBe("\x01");
  expect(keySequence(press("ArrowRight", { metaKey: true }))).toBe("\x05");
  expect(keySequence(press("ArrowLeft", { altKey: true }))).toBe("\x1bb");
  expect(keySequence(press("ArrowRight", { altKey: true }))).toBe("\x1bf");
  expect(keySequence(press("Delete", { altKey: true }))).toBe("\x1bd");
  expect(keySequence(press("ArrowLeft"))).toBeUndefined();
  expect(keySequence(press("ArrowLeft", { metaKey: true, altKey: true }))).toBeUndefined();
  expect(keySequence(press("ArrowLeft", { metaKey: true, shiftKey: true }))).toBeUndefined();
});

test("Cmd+Up/Down scroll to the ends of the scrollback", () => {
  expect(scrollEnd(press("ArrowUp", { metaKey: true }))).toBe("top");
  expect(scrollEnd(press("ArrowDown", { metaKey: true }))).toBe("bottom");
  expect(scrollEnd(press("ArrowUp"))).toBeUndefined();
  expect(scrollEnd(press("ArrowUp", { metaKey: true, shiftKey: true }))).toBeUndefined();
});
