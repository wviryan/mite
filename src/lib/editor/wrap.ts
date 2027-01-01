import { countColumn, type EditorState, RangeSetBuilder } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";

/** Line decorations that start a line's wrapped rows under its leading whitespace, for the lines in `ranges`. */
export function hangingIndents(state: EditorState, ranges: readonly { from: number; to: number }[]): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  for (const { from, to } of ranges) {
    for (let pos = from; pos <= to;) {
      const line = state.doc.lineAt(pos);
      const indent = countColumn(/^[ \t]*/.exec(line.text)![0], state.tabSize);
      // The 6px is .cm-line's own left padding, which this replaces.
      const style = `text-indent: -${indent}ch; padding-left: calc(6px + ${indent}ch)`;
      if (indent) builder.add(line.from, line.from, Decoration.line({ attributes: { style } }));
      pos = line.to + 1;
    }
  }
  return builder.finish();
}

const indentPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = hangingIndents(view.state, view.visibleRanges);
    }
    update({ view, startState, state, docChanged, viewportChanged }: ViewUpdate) {
      if (docChanged || viewportChanged || startState.tabSize !== state.tabSize) {
        this.decorations = hangingIndents(state, view.visibleRanges);
      }
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

/** Long lines wrap instead of scrolling sideways. */
export const wrapLines = [EditorView.lineWrapping, indentPlugin];
