import type { EditorState, Text } from "@codemirror/state";

/** An open file: its editor state (text, cursor, undo history) and the text last read from or written to disk. */
export type Tab = { path: string; state: EditorState; saved: Text };

/** Open editor tabs; each keeps its own EditorState so undo history and cursor survive tab switches. */
export class Tabs {
  list = $state<Tab[]>([]);
  activePath = $state<string | null>(null);

  get active(): Tab | undefined {
    return this.find(this.activePath);
  }

  /** Focuses the tab for `path`; false when it isn't open. */
  focus(path: string): boolean {
    if (!this.find(path)) return false;
    this.activePath = path;
    return true;
  }

  /** Focuses the tab for `path`, adding it with `state` when it isn't open yet. */
  open(path: string, state: EditorState) {
    if (!this.find(path)) this.list.push({ path, state, saved: state.doc });
    this.activePath = path;
  }

  /** Closes the tab for `path`; closing the active one focuses its right neighbour, else its left one. */
  close(path: string) {
    const index = this.list.findIndex((tab) => tab.path === path);
    if (index < 0) return;
    this.list.splice(index, 1);
    if (this.activePath === path) this.activePath = (this.list[index] ?? this.list[index - 1])?.path ?? null;
  }

  update(path: string, state: EditorState) {
    const tab = this.find(path);
    if (tab) tab.state = state;
  }

  markSaved(path: string, doc: Text) {
    const tab = this.find(path);
    if (tab) tab.saved = doc;
  }

  private find(path: string | null): Tab | undefined {
    return this.list.find((tab) => tab.path === path);
  }
}

export function isDirty(tab: Tab): boolean {
  return !tab.state.doc.eq(tab.saved);
}

export function dirtyTabs(tabs: Tab[]): Tab[] {
  return tabs.filter(isDirty);
}
