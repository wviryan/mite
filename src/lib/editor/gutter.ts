import { Chunk } from "@codemirror/merge";
import { RangeSet, StateEffect, StateField, Text } from "@codemirror/state";
import { EditorView, gutter, GutterMarker } from "@codemirror/view";

/** Past this many characters a file isn't compared, so typing stays fast. */
const maxLength = 1_000_000;

/** Sets the committed text the document is compared with; null removes the marks. */
export const setBase = StateEffect.define<string | null>();

/** Sets the 1-based lines to mark as changed in place of the base's changes; null goes back to the base. */
export const setLines = StateEffect.define<number[] | null>();

type Kind = "added" | "changed" | "deleted" | "deletedBelow";

class Mark extends GutterMarker {
  constructor(readonly kind: Kind) {
    super();
    this.elementClass = `cm-diff-${kind}`;
  }
}

function marksFor(base: Text | null, doc: Text): RangeSet<Mark> {
  if (!base || base.length > maxLength || doc.length > maxLength) return RangeSet.empty;
  const marks = [];
  for (const { fromA, toA, fromB, toB, endB } of Chunk.build(base, doc, { scanLimit: 500 })) {
    if (fromB === toB) {
      // Lines deleted past the last line have no line below them to carry the mark.
      const below = fromB > doc.length;
      marks.push(new Mark(below ? "deletedBelow" : "deleted").range(doc.lineAt(Math.min(fromB, doc.length)).from));
      continue;
    }
    const mark = new Mark(fromA === toA ? "added" : "changed");
    const last = doc.lineAt(Math.min(endB, doc.length)).number;
    for (let line = doc.lineAt(fromB).number; line <= last; line++) marks.push(mark.range(doc.line(line).from));
  }
  return RangeSet.of(marks);
}

/** A changed mark on each of `lines` that `doc` has. */
function marksOn(lines: number[], doc: Text): RangeSet<Mark> {
  const mark = new Mark("changed");
  return RangeSet.of(lines.filter((line) => line <= doc.lines).map((line) => mark.range(doc.line(line).from)));
}

/** Given lines keep their marks, moved with the edits, and the base's changes show only without them. */
const diffField = StateField.define<{ base: Text | null; lines: RangeSet<Mark> | null; marks: RangeSet<Mark> }>({
  create: () => ({ base: null, lines: null, marks: RangeSet.empty }),
  update(diff, transaction) {
    let { base, lines } = diff;
    if (lines && transaction.docChanged) lines = lines.map(transaction.changes);
    for (const effect of transaction.effects) {
      if (effect.is(setBase)) base = effect.value === null ? null : transaction.state.toText(effect.value);
      if (effect.is(setLines)) lines = effect.value && marksOn(effect.value, transaction.newDoc);
    }
    if (lines) return { base, lines, marks: lines };
    if (base === diff.base && !diff.lines && !transaction.docChanged) return diff;
    return { base, lines, marks: marksFor(base, transaction.newDoc) };
  },
});

/** The marked lines of `state` as [1-based line, kind], in order. */
export function markedLines(state: EditorView["state"]): [number, Kind][] {
  const lines: [number, Kind][] = [];
  for (const marks = state.field(diffField).marks.iter(); marks.value; marks.next()) {
    lines.push([state.doc.lineAt(marks.from).number, marks.value.kind]);
  }
  return lines;
}

const triangle = {
  content: '""',
  position: "absolute",
  left: "0",
  border: "4px solid transparent",
  borderLeftColor: "var(--error)",
};

/** A bar beside added and changed lines (or the given lines) and a triangle where lines were deleted. */
export const diffGutter = [
  diffField,
  gutter({ class: "cm-diffGutter", markers: (view) => view.state.field(diffField).marks }),
  EditorView.baseTheme({
    ".cm-diffGutter": { width: "3px" },
    ".cm-diffGutter .cm-gutterElement": { position: "relative" },
    ".cm-diffGutter .cm-diff-added": { background: "var(--added)" },
    ".cm-diffGutter .cm-diff-changed": { background: "var(--modified)" },
    ".cm-diff-deleted::after": { ...triangle, top: "-4px" },
    ".cm-diff-deletedBelow::after": { ...triangle, bottom: "-4px" },
  }),
];
