import { syntaxTree } from "@codemirror/language";
import { Prec, type EditorState } from "@codemirror/state";
import { keymap, type Command } from "@codemirror/view";

// A checkbox with a number behind it, as in `- [ ] 11. text`, with or without the list marker.
const numberedTask = /^(\s*(?:[-*+] +)?\[)[ xX](\] +)(\d+)\.(?= |$)/;

function inCodeBlock(state: EditorState, pos: number): boolean {
  for (let node = syntaxTree(state).resolveInner(pos, -1); node.parent; node = node.parent)
    if (node.name === "FencedCode" || node.name === "CodeBlock") return true;
  return false;
}

/** Enter on a numbered checkbox item starts the next number, unchecked; on an item left empty it removes the marker. */
const continueNumberedTask: Command = ({ state, dispatch }) => {
  const { main, ranges } = state.selection;
  const line = state.doc.lineAt(main.head);
  const match = numberedTask.exec(line.text);
  if (ranges.length > 1 || !main.empty || !match || main.head < line.from + match[0].length) return false;
  if (inCodeBlock(state, main.head)) return false;
  const [marker, open, close, number] = match;
  const next = `${state.lineBreak}${open} ${close}${Number(number) + 1}. `;
  const change = line.text.slice(marker.length).trim()
    ? { from: main.head, to: line.to - line.text.slice(main.head - line.from).trimStart().length, insert: next }
    : { from: line.from, to: line.to, insert: "" };
  dispatch(
    state.update({
      changes: change,
      selection: { anchor: change.from + change.insert.length },
      scrollIntoView: true,
      userEvent: "input",
    }),
  );
  return true;
};

// Ahead of Markdown's own Enter, which would leave the number out.
export const numberedTaskKeymap = Prec.highest(keymap.of([{ key: "Enter", run: continueNumberedTask }]));
