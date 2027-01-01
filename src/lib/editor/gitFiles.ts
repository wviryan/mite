import type { StreamParser, StringStream } from "@codemirror/language";

const languageData = { commentTokens: { line: "#" } };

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
  languageData,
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
  languageData,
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

const scissors = /^# -+ >8 -+$/;

/** Commit, merge and tag messages: the subject line and what git leaves out of the message. */
export const gitCommit: StreamParser<{ first: boolean; cut: boolean }> = {
  name: "gitcommit",
  languageData,
  startState: () => ({ first: true, cut: false }),
  blankLine(state) {
    state.first = false;
  },
  token(stream, state) {
    const first = state.first;
    state.first = false;
    state.cut ||= scissors.test(stream.string);
    const comment = state.cut || stream.peek() === "#";
    stream.skipToEnd();
    if (comment) return "comment";
    return first ? "heading" : null;
  },
};

const rebaseCommand =
  /^(pick|reword|edit|squash|fixup|exec|drop|break|label|reset|merge|update-ref|[presfxdbltmu])(?=\s|$)/;

/** The to-do list of an interactive rebase: a command per line, most followed by a commit hash. */
export const gitRebase: StreamParser<{ hash: boolean }> = {
  name: "gitrebase",
  languageData,
  startState: () => ({ hash: false }),
  token(stream, state) {
    if (stream.sol()) {
      state.hash = false;
      if (stream.peek() === "#") {
        stream.skipToEnd();
        return "comment";
      }
      if (stream.match(rebaseCommand)) {
        state.hash = true;
        return "keyword";
      }
    }
    // `fixup -C` and `merge -C` put an option before the hash.
    if (stream.eatSpace() || stream.match(/^-[Cc](?=\s)/)) return null;
    const hash = state.hash && stream.match(/^[0-9a-f]{4,}(?=\s|$)/);
    state.hash = false;
    if (hash) return "atom";
    stream.skipToEnd();
    return null;
  },
};
