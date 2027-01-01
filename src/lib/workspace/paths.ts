/** Where `path` is after `from` was renamed to `to`: unchanged unless it is `from` or lies under it. */
export function renamedPath(path: string, from: string, to: string): string {
  return path === from || path.startsWith(`${from}/`) ? to + path.slice(from.length) : path;
}

/** The folder holding `path`; empty when the path names none. */
export const parentOf = (path: string) => path.slice(0, Math.max(path.lastIndexOf("/"), 0));

/** The last part of `path`: the file's or folder's own name. */
export const baseName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** `path`, which lies under the folder `dir`, as named from there. */
export const relativeTo = (path: string, dir: string) => path.slice(dir.length + 1);
