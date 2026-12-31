const limit = 200;

type Match = { path: string; score: number };
/** Per list, the last query and the paths that hold it: a longer query can only match among those. */
const narrowed = new WeakMap<string[], { wanted: string; found: string[] }>();

/**
 * The paths holding the query's letters in order (any case), best first, at most 200: letters in the file name, in
 * a row or at the start of a word count more, skipped letters between matches count against; ties go to the shorter
 * path. An empty query keeps the given order.
 */
export function rank(query: string, paths: string[]): string[] {
  if (!query) return paths.slice(0, limit);
  const wanted = query.toLowerCase();
  const last = narrowed.get(paths);
  const found: string[] = [];
  const top: Match[] = [];
  for (const path of last && wanted.startsWith(last.wanted) ? last.found : paths) {
    const text = path.toLowerCase();
    if (!isSubsequence(wanted, text)) continue;
    found.push(path);
    keep(top, { path, score: scoreOf(wanted, path, text) });
  }
  narrowed.set(paths, { wanted, found });
  return top.map(({ path }) => path);
}

/** Puts `match` in its place in `top` (best first, at most `limit`), after its equals. */
function keep(top: Match[], match: Match) {
  const beats = (other: Match) => (match.score - other.score || other.path.length - match.path.length) > 0;
  if (top.length === limit && !beats(top[limit - 1])) return;
  let low = 0;
  let high = top.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (beats(top[middle])) high = middle;
    else low = middle + 1;
  }
  top.splice(low, 0, match);
  if (top.length > limit) top.pop();
}

// scoreOf's two rows, reused from path to path.
let best = new Float64Array(256);
let next = new Float64Array(256);

/** The score of the best way to find `query` (lower case) in `path`, which holds it; `text` is `path` in lower case. */
function scoreOf(query: string, path: string, text: string): number {
  const length = text.length;
  if (length > best.length) {
    best = new Float64Array(length);
    next = new Float64Array(length);
  }
  const name = path.lastIndexOf("/") + 1;
  const worth = (i: number) => 1 + (i >= name ? 2 : 0) + (startsWord(path, i) ? 3 : 0);
  // best[i]: the highest score with the query letters so far, the last of them at text[i].
  const first = query.charCodeAt(0);
  for (let i = 0; i < length; i++) best[i] = text.charCodeAt(i) === first ? worth(i) : -Infinity;
  for (let letter = 1; letter < query.length; letter++) {
    const wanted = query.charCodeAt(letter);
    next[0] = -Infinity;
    let afterGap = -Infinity; // the best earlier match, less one per letter skipped since
    for (let i = 1; i < length; i++) {
      afterGap = Math.max(afterGap, i > 1 ? best[i - 2] : -Infinity) - 1;
      next[i] = text.charCodeAt(i) === wanted ? worth(i) + Math.max(best[i - 1] + 4, afterGap) : -Infinity;
    }
    [best, next] = [next, best];
  }
  let score = -Infinity;
  for (let i = 0; i < length; i++) score = Math.max(score, best[i]);
  return score;
}

function isSubsequence(query: string, text: string): boolean {
  let at = -1;
  for (let i = 0; i < query.length; i++) if ((at = text.indexOf(query[i], at + 1)) < 0) return false;
  return true;
}

/** At the path's start, after a separator, or a capital after a small letter. */
function startsWord(path: string, i: number): boolean {
  return i === 0 || "/._- ".includes(path[i - 1]) || (/[a-z]/.test(path[i - 1]) && /[A-Z]/.test(path[i]));
}
