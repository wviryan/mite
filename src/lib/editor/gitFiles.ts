import type { StreamParser, StringStream } from "@codemirror/language";

/** One piece of a path pattern; an escaped character is plain. */
function pattern(stream: StringStream): string | null {
  if (stream.match(/^\\./)) return null;
  if (stream.match(/^(\*+|\?|\[[!^]?\]?[^\]]*\])/)) return "atom";
  if (stream.eat("/")) return "operator";
  stream.next();
  return null;
}

/** `.gitignore` and the files written like it. */
export const gitIgnore: StreamParser<unknown> = {
  name: "gitignore",
  token(stream) {
    if (stream.sol()) {
      if (stream.eat("#")) {
        stream.skipToEnd();
        return "comment";
      }
      if (stream.eat("!")) return "keyword";
    }
    return pattern(stream);
  },
};

/** `.gitattributes`: a path pattern, then the attributes it gets. */
export const gitAttributes: StreamParser<{ attributes: boolean }> = {
  name: "gitattributes",
  startState: () => ({ attributes: false }),
  token(stream, state) {
    if (stream.sol()) state.attributes = false;
    const indent = stream.sol();
    if (stream.eatSpace()) {
      state.attributes ||= !indent;
      return null;
    }
    const before = stream.string.slice(0, stream.pos);
    if (!before.trim() && stream.eat("#")) {
      stream.skipToEnd();
      return "comment";
    }
    if (!state.attributes) return pattern(stream);
    if (before.endsWith("=")) {
      stream.eatWhile(/\S/);
      return "string";
    }
    if (stream.eat("=")) return "operator";
    if (/\s$/.test(before) && stream.eat(/[-!]/)) return "keyword";
    stream.match(/^[^\s=]+/);
    return "propertyName";
  },
};
