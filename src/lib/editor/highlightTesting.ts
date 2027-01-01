import { StreamLanguage, type StreamParser } from "@codemirror/language";
import { classHighlighter, highlightTree } from "@lezer/highlight";

/** The coloured pieces of `source` as `[text, token]`, neighbours of one colour joined. */
export function colors(parser: StreamParser<unknown>, source: string): [string, string][] {
  const spans: { from: number; to: number; token: string }[] = [];
  const tree = StreamLanguage.define(parser).parser.parse(source);
  highlightTree(tree, classHighlighter, (from, to, classes) => {
    const token = classes.replaceAll("tok-", "");
    const last = spans.at(-1);
    if (last?.to === from && last.token === token) last.to = to;
    else spans.push({ from, to, token });
  });
  return spans.map(({ from, to, token }) => [source.slice(from, to), token]);
}
