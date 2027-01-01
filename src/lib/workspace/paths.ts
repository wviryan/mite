/** Where `path` is after `from` was renamed to `to`: unchanged unless it is `from` or lies under it. */
export function renamedPath(path: string, from: string, to: string): string {
  return path === from || path.startsWith(`${from}/`) ? to + path.slice(from.length) : path;
}
