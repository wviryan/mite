const limit = 200;

/**
 * The paths holding the query's letters in order (any case), best first, at most 200: letters in the file name, in
 * a row or at the start of a word count more, skipped letters between matches count against; ties go to the shorter
 * path. An empty query keeps the given order.
 */
export function rank(query: string, paths: string[]): string[] {
  if (!query) return paths.slice(0, limit);
  const wanted = query.toLowerCase();
  return paths
    .flatMap((path) => {
      const score = scoreOf(wanted, path);
      return score === null ? [] : [{ path, score }];
    })
    .sort((a, b) => b.score - a.score || a.path.length - b.path.length)
    .slice(0, limit)
    .map(({ path }) => path);
}

/** The score of the best way to find `query` (lower case) in `path`; null when it isn't there. */
function scoreOf(query: string, path: string): number | null {
  const text = path.toLowerCase();
  if (!isSubsequence(query, text)) return null;
  const name = path.lastIndexOf("/") + 1;
  const worth = (i: number) => 1 + (i >= name ? 2 : 0) + (startsWord(path, i) ? 3 : 0);
  // best[i]: the highest score with the query letters so far, the last of them at text[i].
  let best = Array.from(text, (char, i) => (char === query[0] ? worth(i) : -Infinity));
  for (const letter of query.slice(1)) {
    const next: number[] = new Array(text.length).fill(-Infinity);
    let afterGap = -Infinity; // the best earlier match, less one per letter skipped since
    for (let i = 1; i < text.length; i++) {
      afterGap = Math.max(afterGap, best[i - 2] ?? -Infinity) - 1;
      if (text[i] === letter) next[i] = worth(i) + Math.max(best[i - 1] + 4, afterGap);
    }
    best = next;
  }
  return best.reduce((a, b) => Math.max(a, b));
}

function isSubsequence(query: string, text: string): boolean {
  let found = 0;
  for (let i = 0; i < text.length && found < query.length; i++) if (text[i] === query[found]) found++;
  return found === query.length;
}

/** At the path's start, after a separator, or a capital after a small letter. */
function startsWord(path: string, i: number): boolean {
  return i === 0 || "/._- ".includes(path[i - 1]) || (/[a-z]/.test(path[i - 1]) && /[A-Z]/.test(path[i]));
}
