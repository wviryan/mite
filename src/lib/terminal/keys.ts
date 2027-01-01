type KeyPress = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">;

/** What a key press sends instead of xterm's own bytes; undefined leaves the press to xterm. */
export function keySequence({ key, metaKey, ctrlKey, altKey, shiftKey }: KeyPress): string | undefined {
  if (ctrlKey || altKey) return;
  // ESC+CR, which Claude Code and zsh read as a newline instead of submit.
  if (key === "Enter" && shiftKey && !metaKey) return "\x1b\r";
  // Ctrl+U: zsh clears the whole line, bash and Claude Code up to the cursor.
  if (key === "Backspace" && metaKey && !shiftKey) return "\x15";
}
