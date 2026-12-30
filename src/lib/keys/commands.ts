const commands = new Map<string, () => void>();

/** Makes `run` the action of command `id` (e.g. "file.save"); returns a function that unregisters it. */
export function register(id: string, run: () => void): () => void {
  commands.set(id, run);
  return () => {
    if (commands.get(id) === run) commands.delete(id);
  };
}

/** Runs command `id`; false when nothing is registered for it. */
export function runCommand(id: string): boolean {
  const run = commands.get(id);
  run?.();
  return run !== undefined;
}
