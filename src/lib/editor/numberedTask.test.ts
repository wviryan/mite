import { defaultKeymap } from "@codemirror/commands";
import { EditorSelection, EditorState, type Transaction } from "@codemirror/state";
import { keymap, type EditorView } from "@codemirror/view";
import { expect, test } from "vitest";
import { languageFor } from "./language";

/** Presses Enter at `|` with the Markdown file's keys, returning the text with `|` at the new cursor. */
async function enter(text: string) {
  const markdown = await languageFor("/TODO.md")!.load();
  let state = EditorState.create({
    doc: text.replace("|", ""),
    selection: EditorSelection.cursor(text.indexOf("|")),
    extensions: [markdown, keymap.of(defaultKeymap)],
  });
  const target = {
    get state() {
      return state;
    },
    dispatch: (transaction: Transaction) => (state = transaction.state),
  } as unknown as EditorView;
  state
    .facet(keymap)
    .flat()
    .some((binding) => binding.key === "Enter" && binding.run!(target));
  const { head } = state.selection.main;
  return `${state.sliceDoc(0, head)}|${state.sliceDoc(head)}`;
}

test.each([
  ["- [ ] 11. scroll|", "- [ ] 11. scroll\n- [ ] 12. |"],
  ["- [x] 9. done|", "- [x] 9. done\n- [ ] 10. |"],
  ["[ ] 12.|", "|"],
  ["[ ] 11. a|", "[ ] 11. a\n[ ] 12. |"],
  ["  - [ ] 1. one| two", "  - [ ] 1. one\n  - [ ] 2. |two"],
  // An item left empty ends the list.
  ["- [ ] 11. a\n- [ ] 12. |", "- [ ] 11. a\n|"],
  // Other lines and code blocks keep Markdown's own Enter.
  ["- [ ] plain|", "- [ ] plain\n- [ ] |"],
  ["```\n- [ ] 1. a|\n```", "```\n- [ ] 1. a\n|\n```"],
])("Enter in %j", async (before, after) => {
  expect(await enter(before)).toBe(after);
});
