const EVENT = "dropfiles";

// A control character can't be backslash-escaped: a newline would run the line, an ESC could end a bracketed paste.
const escapeChar = (char: string) =>
  /\p{Cc}/u.test(char) ? `$'\\x${char.charCodeAt(0).toString(16).padStart(2, "0")}'` : `\\${char}`;

/** Paths as a shell reads them back, space-separated, with a trailing space for what is typed next. */
export const shellPaths = (paths: string[]): string =>
  paths.map((path) => path.replace(/[^\p{L}\p{M}\p{N}_\-./,:@%+=]/gu, escapeChar) + " ").join("");

/** Hands files dropped on `target` to the terminal showing there. */
export const dropFiles = (target: Element, paths: string[]) =>
  target.dispatchEvent(new CustomEvent(EVENT, { detail: paths }));

/** Calls `ondrop` with the files dropped on a terminal's `host`. */
export const onDropFiles = (host: Element, ondrop: (paths: string[]) => void) =>
  host.addEventListener(EVENT, (event) => ondrop((event as CustomEvent<string[]>).detail));
