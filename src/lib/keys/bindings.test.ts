import { expect, test, vi } from "vitest";
import { dispatchKey, shortcuts } from "./bindings.svelte";
import { register } from "./commands";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

// Tests run without a DOM: a key's target only has to say whether it sits in a terminal.
class Target {
  constructor(private terminal: boolean) {}
  closest = () => (this.terminal ? this : null);
}
vi.stubGlobal("Element", Target);

/** Presses a letter with one modifier held; true if mite kept the key from whoever else wants it. */
function press(letter: string, modifier: "metaKey" | "ctrlKey", terminal: boolean) {
  const preventDefault = vi.fn();
  dispatchKey({
    code: `Key${letter}`,
    key: letter.toLowerCase(),
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    [modifier]: true,
    target: new Target(terminal),
    preventDefault,
    stopPropagation: () => {},
  } as unknown as KeyboardEvent);
  return preventDefault.mock.calls.length > 0;
}

test("a focused terminal keeps all but the Cmd chords that aren't passed through to the shell", () => {
  shortcuts.keymap = { "file.save": "Cmd+S", "tab.close": "Ctrl+C", "markdown.toggle": "Cmd+E" };
  shortcuts.passToTerminal = new Set(["markdown.toggle"]);
  const ran: string[] = [];
  for (const id of Object.keys(shortcuts.keymap)) register(id, () => void ran.push(id));

  expect(press("C", "ctrlKey", true)).toBe(false);
  expect(press("E", "metaKey", true)).toBe(false);
  expect(press("S", "metaKey", true)).toBe(true);
  expect(ran).toEqual(["file.save"]);

  expect(press("C", "ctrlKey", false)).toBe(true);
  expect(ran).toEqual(["file.save", "tab.close"]);
});
