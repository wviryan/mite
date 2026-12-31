import {
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  replaceAll,
  replaceNext,
  SearchQuery,
  setSearchQuery,
} from "@codemirror/search";
import type { EditorState } from "@codemirror/state";
import { type EditorView, type Panel, runScopeHandlers, type ViewUpdate } from "@codemirror/view";

/** The number of matches of `query`, counted up to `cap`, and the 1-based number of the one holding the main
 *  selection. */
export function matchCount(state: EditorState, query: SearchQuery, cap = 1000) {
  let index: number | null = null;
  let total = 0;
  if (!query.valid) return { index, total, capped: false };
  const { from, to } = state.selection.main;
  const cursor = query.getCursor(state);
  for (let next = cursor.next(); !next.done; next = cursor.next()) {
    if (total === cap) return { index, total, capped: true };
    total++;
    if (index === null && next.value.from <= from && to <= next.value.to) index = total;
  }
  return { index, total, capped: false };
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  properties: Partial<HTMLElementTagNameMap[K]>,
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), properties);
  node.append(...children);
  return node;
}

/** mite's find and replace bar, in place of CodeMirror's default form and driven by its search commands. */
export function findPanel(view: EditorView): Panel {
  let query = getSearchQuery(view.state);

  const field = (label: string, value: string) => {
    const input = element("input", { value, placeholder: label, ariaLabel: label, oninput: commit });
    input.spellcheck = false;
    input.autocomplete = "off";
    input.autocapitalize = "off";
    return input;
  };
  const button = (title: string, label: string, onclick: () => void) =>
    element("button", { type: "button", title, ariaLabel: title, onclick }, label);
  const toggle = (title: string, label: string, pressed: boolean) => {
    const node = button(title, label, () => {
      press(node, node.ariaPressed !== "true");
      commit();
    });
    press(node, pressed);
    return node;
  };
  const press = (node: HTMLButtonElement, pressed: boolean) => (node.ariaPressed = String(pressed));

  const find = field("Find", query.search);
  // What Cmd+F on the open panel focuses.
  find.setAttribute("main-field", "true");
  const replace = field("Replace", query.replace);
  const matchCase = toggle("Match case", "Aa", query.caseSensitive);
  const regexp = toggle("Regular expression", ".*", query.regexp);
  const wholeWord = toggle("Whole word", "ab", query.wholeWord);
  const count = element("span", { className: "count" });

  function commit() {
    const next = new SearchQuery({
      search: find.value,
      replace: replace.value,
      caseSensitive: matchCase.ariaPressed === "true",
      regexp: regexp.ariaPressed === "true",
      wholeWord: wholeWord.ariaPressed === "true",
    });
    if (next.eq(query)) return;
    query = next;
    view.dispatch({ effects: setSearchQuery.of(next) });
  }

  /** Fills the fields from a query set outside the panel, as by Cmd+F on a selection. */
  function show(next: SearchQuery) {
    if (next.eq(query)) return;
    query = next;
    find.value = next.search;
    replace.value = next.replace;
    press(matchCase, next.caseSensitive);
    press(regexp, next.regexp);
    press(wholeWord, next.wholeWord);
  }

  function keydown(event: KeyboardEvent) {
    // Esc, Cmd+F and Cmd+G come from CodeMirror's search keymap.
    if (runScopeHandlers(view, event, "search-panel")) event.preventDefault();
    else if (event.key === "Enter" && !event.isComposing && event.target === find) {
      event.preventDefault();
      (event.shiftKey ? findPrevious : findNext)(view);
    } else if (event.key === "Enter" && !event.isComposing && event.target === replace) {
      event.preventDefault();
      replaceNext(view);
    }
  }

  function showCount(state: EditorState) {
    const { index, total, capped } = matchCount(state, query);
    const all = `${total}${capped ? "+" : ""}`;
    if (!query.search) count.textContent = "";
    else if (!total) count.textContent = "No results";
    else count.textContent = index ? `${index} of ${all}` : `${all} ${total === 1 ? "match" : "matches"}`;
  }
  showCount(view.state);

  const dom = element(
    "div",
    { className: "mite-find", onkeydown: keydown },
    element(
      "div",
      { className: "row" },
      find,
      matchCase,
      regexp,
      wholeWord,
      count,
      button("Previous match", "↑", () => findPrevious(view)),
      button("Next match", "↓", () => findNext(view)),
      button("Close", "×", () => closeSearchPanel(view)),
    ),
  );
  if (!view.state.readOnly) {
    const one = button("Replace this match", "Replace", () => replaceNext(view));
    const every = button("Replace every match", "Replace all", () => replaceAll(view));
    one.className = every.className = "text";
    dom.append(element("div", { className: "row" }, replace, one, every));
  }

  return {
    dom,
    top: false,
    mount: () => find.select(),
    update({ state, docChanged, selectionSet, transactions }: ViewUpdate) {
      const queried = transactions.some((tr) => tr.effects.some((effect) => effect.is(setSearchQuery)));
      if (queried) show(getSearchQuery(state));
      if (queried || docChanged || selectionSet) showCount(state);
    },
  };
}
