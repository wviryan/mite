/** A file path printed in a terminal, with its `:line[:column]`; `start` and `end` index the text it was found in. */
export type PathLink = { start: number; end: number; path: string; line?: number; column?: number };

/** Everything in `text` that may be a file path; only a check on disk tells which are. URLs are left out. */
export function findPathLinks(text: string): PathLink[] {
  const plain = text.replace(/\w+:\/\/\S+/g, (url) => " ".repeat(url.length));
  const links: PathLink[] = [];
  for (const match of plain.matchAll(/([^\s"'`()[\]{}<>|,;=:│]+)(?::(\d+))?(?::(\d+))?/g)) {
    const [whole, word, line, column] = match;
    const path = line ? word : word.replace(/[.!?]+$/, "");
    if (!path) continue;
    const start = match.index;
    const end = start + (line ? whole.length : path.length);
    links.push({
      start,
      end,
      path,
      line: line ? Number(line) : undefined,
      column: column ? Number(column) : undefined,
    });
  }
  return links;
}

/** `path` as an absolute path, a relative one taken from the folder `cwd`, without `.` and `..` parts. */
export function resolvePath(cwd: string, path: string): string {
  const parts: string[] = [];
  for (const part of (path.startsWith("/") ? path : `${cwd}/${path}`).split("/")) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  return `/${parts.join("/")}`;
}

/** The part of an xterm buffer line read here. */
type Line = {
  isWrapped: boolean;
  length: number;
  getCell(x: number): { getChars(): string; getWidth(): number } | undefined;
};

/** A character's place in the buffer, counted from 1 as xterm's link ranges are. */
type Cell = { x: number; y: number; width: number };

/** The whole line the buffer row `index` is part of, soft wraps joined, and the cell of each of its characters. */
export function wrappedText(getLine: (index: number) => Line | undefined, index: number) {
  let first = index;
  while (first > 0 && getLine(first)?.isWrapped) first--;
  let text = "";
  const cells: Cell[] = [];
  for (let y = first, line = getLine(y); line && (y === first || line.isWrapped); line = getLine(++y)) {
    for (let x = 0; x < line.length; x++) {
      const cell = line.getCell(x)!;
      const width = cell.getWidth();
      // The second cell of a wide character.
      if (width === 0) continue;
      const chars = cell.getChars() || " ";
      text += chars;
      for (let i = 0; i < chars.length; i++) cells.push({ x: x + 1, y: y + 1, width });
    }
  }
  return { text, cells };
}
