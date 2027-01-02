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

/** The matches of `query`, up to `cap` of them; `capped` when there are more. */
export function findMatches(state: EditorState, query: SearchQuery, cap = 1000) {
  const ranges: { from: number; to: number }[] = [];
  if (!query.valid) return { ranges, capped: false };
  const cursor = query.getCursor(state);
  for (let next = cursor.next(); !next.done; next = cursor.next()) {
    if (ranges.length === cap) return { ranges, capped: true };
    ranges.push(next.value);
  }
  return { ranges, capped: false };
}

/** The 1-based number of the match holding `selection`, or null. */
export function matchAt(ranges: { from: number; to: number }[], selection: { from: number; to: number }) {
  const at = ranges.findIndex(({ from, to }) => from <= selection.from && selection.to <= to);
  return at < 0 ? null : at + 1;
}

/** What a find bar says about its matches: which one is current (1-based), else how many there are. */
export function countLabel(search: string, index: number | null, total: number, capped = false) {
  const all = `${total}${capped ? "+" : ""}`;
  if (!search) return "";
  if (!total) return "No results";
  return index ? `${index} of ${all}` : `${all} ${total === 1 ? "match" : "matches"}`;
}

/** How long typing pauses before the matches are counted again: a count can read the whole file. */
const COUNT_DELAY = 100;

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

  // Kept between recounts, so moving the cursor doesn't read the file again.
  let matches = findMatches(view.state, query);
  let pending: ReturnType<typeof setTimeout> | undefined;

  function showCount(state: EditorState) {
    const index = matchAt(matches.ranges, state.selection.main);
    count.textContent = countLabel(query.search, index, matches.ranges.length, matches.capped);
  }
  showCount(view.state);

  function recount() {
    clearTimeout(pending);
    pending = setTimeout(() => {
      pending = undefined;
      matches = findMatches(view.state, query);
      showCount(view.state);
    }, COUNT_DELAY);
  }

  const dom = element(
    "div",
    { className: "mite-find", onkeydown: keydown },
    element(
      "div",
      { className: "row" },
      element("div", { className: "mite-field" }, find, matchCase, regexp, wholeWord),
      count,
      button("Previous match", "↑", () => findPrevious(view)),
      button("Next match", "↓", () => findNext(view)),
      button("Close", "×", () => closeSearchPanel(view)),
    ),
  );
  if (!view.state.readOnly) {
    const one = button("Replace this match", "", () => replaceNext(view));
    const every = button("Replace every match", "", () => replaceAll(view));
    one.className = "mite-icon replace";
    every.className = "mite-icon replace-all";
    dom.append(element("div", { className: "row" }, element("div", { className: "mite-field" }, replace), one, every));
  }

  return {
    dom,
    top: false,
    mount: () => find.select(),
    update({ state, docChanged, selectionSet, transactions }: ViewUpdate) {
      const queried = transactions.some((tr) => tr.effects.some((effect) => effect.is(setSearchQuery)));
      if (queried) show(getSearchQuery(state));
      if (queried || docChanged) recount();
      // While a recount is due, the kept matches are outdated.
      else if (selectionSet && pending === undefined) showCount(state);
    },
    destroy: () => clearTimeout(pending),
  };
}
