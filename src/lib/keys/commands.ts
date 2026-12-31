const commands = new Map<string, () => boolean | void>();

/**
 * Makes `run` the action of command `id` (e.g. "file.save"); returns a function that unregisters it. A `run` that
 * returns false declines, so the key press goes on to whoever else handles it.
 */
export function register(id: string, run: () => boolean | void): () => void {
  commands.set(id, run);
  return () => {
    if (commands.get(id) === run) commands.delete(id);
  };
}

/** Runs command `id`; false when nothing is registered for it or it declines. */
export function runCommand(id: string): boolean {
  const run = commands.get(id);
  return run !== undefined && run() !== false;
}
