import type { StreamParser, StringStream } from "@codemirror/language";
import { shell } from "@codemirror/legacy-modes/mode/shell";

type State = {
  /** The line ended in `\`, so the next one carries on with it. */
  continued: boolean;
  recipe: boolean;
  /** A target or variable name, and its operator, may still follow. */
  head: boolean;
  /** Closing brackets of the references still open. */
  closers: string[];
  shell: { tokens: unknown[] };
};

const directive =
  /^(-include|include|ifeq|ifneq|ifdef|ifndef|else|endif|define|endef|export|unexport|override|\.PHONY)(?![\w.-])/;
const assignment = /^(::=|:=|\?=|\+=|!=|=)/;
// A `$(`, `${` or automatic variable; `$$` is matched too, so that its second `$` starts nothing.
const dollar = /\$\$|\$[({@<^*?+%|]/g;
const targetVariable = /^\s*(?:(?:override|export)\s+)?[^\s:=#$]+\s*(?:::=|:=|\?=|\+=|!=|=)/;

/** Where the next make reference starts, else the end of the line. */
function nextReference(line: string, from: number): number {
  dollar.lastIndex = from;
  for (let match = dollar.exec(line); match; match = dollar.exec(line)) if (match[0] !== "$$") return match.index;
  return line.length;
}

/** Reads on until the open references close or the line ends. */
function reference(stream: StringStream, closers: string[]): string {
  while (closers.length && !stream.eol()) {
    const next = stream.next();
    const closer = closers[closers.length - 1];
    if (next === closer) closers.pop();
    else if (next === (closer === ")" ? "(" : "{")) closers.push(closer);
  }
  return "atom";
}

/** The first `:` or assignment operator in `text`, past any references. */
function separator(text: string): string | undefined {
  let plain = text;
  let last;
  do {
    last = plain;
    plain = plain.replace(/\$\([^()]*\)|\$\{[^{}]*\}/g, "");
  } while (plain !== last);
  return /::=|:=|\?=|\+=|!=|=|:/.exec(plain.split("#")[0])?.[0];
}

function recipeToken(stream: StringStream, state: State): string | null {
  // The shell mode only sees the text up to the next reference, so its strings carry on around it.
  const line = stream.string;
  stream.string = line.slice(0, nextReference(line, stream.pos));
  const style = shell.token(stream, state.shell);
  stream.string = line;
  if (style === "comment") stream.skipToEnd();
  return style;
}

function lineToken(stream: StringStream, state: State): string | null {
  if (stream.eatSpace()) return null;
  if (stream.eat("#")) {
    stream.skipToEnd();
    return "comment";
  }
  if (stream.match(/^(\\.|\$\$)/)) return null;
  const word = (state.head && stream.match(directive)) as RegExpMatchArray | null;
  if (word) {
    // A name or another directive can follow these; the rest of the other directive lines is never one.
    if (!/^(define|else|export|unexport|override|\.PHONY)$/.test(word[0])) state.head = false;
    return "keyword";
  }
  if (state.head) {
    if (stream.match(assignment)) {
      state.head = false;
      return "operator";
    }
    if (stream.eat(":")) {
      // `target: NAME = value` sets a variable for that target.
      const rest = stream.string.slice(stream.pos);
      state.head = rest.startsWith(":") || targetVariable.test(rest);
      return "operator";
    }
  }
  if (!stream.match(/^(?:(?![?+!]=)[^\s:=#$\\])+/)) {
    stream.next();
    return null;
  }
  if (!state.head) return null;
  const found = separator(stream.string.slice(stream.pos));
  return found === undefined ? null : found === ":" ? "labelName" : "propertyName";
}

export const makefile: StreamParser<State> = {
  name: "makefile",
  languageData: { commentTokens: { line: "#" } },
  startState: () => ({
    continued: false,
    recipe: false,
    head: true,
    closers: [],
    shell: shell.startState!(0) as State["shell"],
  }),
  copyState: (state) => ({ ...state, closers: [...state.closers], shell: { tokens: [...state.shell.tokens] } }),
  blankLine: (state) => {
    state.continued = false;
  },
  token(stream, state) {
    if (stream.sol()) {
      const fresh = !state.continued;
      state.continued = stream.string.endsWith("\\");
      if (fresh) {
        state.recipe = stream.string.startsWith("\t");
        state.head = true;
        state.closers = [];
        state.shell = shell.startState!(0) as State["shell"];
        // The tab, and the `@`, `-` or `+` that tell make how to run the line.
        if (state.recipe && stream.match(/^\s*[@+-]*/)) return null;
      }
    }
    if (state.closers.length) return reference(stream, state.closers);
    const opening = stream.match(/^\$([({])/) as RegExpMatchArray | null;
    if (opening) {
      state.closers.push(opening[1] === "(" ? ")" : "}");
      return reference(stream, state.closers);
    }
    if (stream.match(/^\$[@<^*?+%|]/)) return "atom";
    return state.recipe ? recipeToken(stream, state) : lineToken(stream, state);
  },
};
