type KeyPress = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">;

// The bytes of the shell's emacs-style line editing, which zsh, bash and Claude Code read.
const cmdKeys: Record<string, string> = {
  // Ctrl+A and Ctrl+E: the line's start and end.
  ArrowLeft: "\x01",
  ArrowRight: "\x05",
  // Ctrl+U: zsh clears the whole line, bash and Claude Code up to the cursor.
  Backspace: "\x15",
};
// ESC+b, f and d: back a word, forward a word, delete the next word. Option+Backspace is already right in xterm.
const optionKeys: Record<string, string> = { ArrowLeft: "\x1bb", ArrowRight: "\x1bf", Delete: "\x1bd" };

/** What a key press sends instead of xterm's own bytes; undefined leaves the press to xterm. */
export function keySequence({ key, metaKey, ctrlKey, altKey, shiftKey }: KeyPress): string | undefined {
  if (ctrlKey) return;
  // ESC+CR, which Claude Code and zsh read as a newline instead of submit.
  if (shiftKey) return key === "Enter" && !metaKey && !altKey ? "\x1b\r" : undefined;
  if (metaKey) return altKey ? undefined : cmdKeys[key];
  if (altKey) return optionKeys[key];
}

/** The end of the scrollback that Cmd+Up or Cmd+Down jumps to; xterm sends nothing for them. */
export function scrollEnd({ key, metaKey, ctrlKey, altKey, shiftKey }: KeyPress): "top" | "bottom" | undefined {
  if (!metaKey || ctrlKey || altKey || shiftKey) return;
  if (key === "ArrowUp") return "top";
  if (key === "ArrowDown") return "bottom";
}
