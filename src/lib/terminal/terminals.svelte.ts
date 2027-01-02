const defaultTitle = (key: number) => `Terminal ${key}`;

// Claude Code starts its title with ✳ when idle and a braille spinner frame when working.
const statusSymbol = /^(?:(✳)\uFE0F?|[\u2800-\u28FF])\s*/;

/** A terminal tab; its shell lives in the Terminal component mounted for it, keyed by `key`, and starts in `cwd` (default: the workspace root). `rang` marks a bell not seen yet, `status` is what the title's leading symbol says the program is doing. */
export type TerminalTab = { key: number; title: string; rang: boolean; cwd?: string; status?: "idle" | "working" };

/** Open terminal tabs, the focused one, and whether they fill the main area in place of the editor. */
export class Terminals {
  list = $state<TerminalTab[]>([]);
  activeKey = $state<number | null>(null);
  shown = $state(false);
  private next = 1;

  /** Adds a terminal tab, starting in `cwd` if given, focuses it and shows the terminals. */
  add(cwd?: string) {
    const key = this.next++;
    this.list.push({ key, title: defaultTitle(key), rang: false, cwd });
    this.activeKey = key;
    this.shown = true;
  }

  /** Swaps the editor for the terminals or back; showing them with none open opens one. */
  toggle() {
    if (this.shown) this.shown = false;
    else if (this.list.length) this.shown = true;
    else this.add();
  }

  focus(key: number) {
    this.activeKey = key;
  }

  /** Names a tab as its program asks, turning a leading status symbol into `status`; an empty title brings back the default one. */
  rename(key: number, title: string) {
    const tab = this.find(key);
    if (!tab) return;
    const symbol = statusSymbol.exec(title);
    tab.status = symbol ? (symbol[1] ? "idle" : "working") : undefined;
    tab.title = title.slice(symbol?.[0].length ?? 0) || defaultTitle(key);
  }

  ring(key: number) {
    const tab = this.find(key);
    if (tab) tab.rang = true;
  }

  /** Clears the active tab's mark; for when it is on screen. */
  seen() {
    const tab = this.activeKey === null ? undefined : this.find(this.activeKey);
    if (tab?.rang) tab.rang = false;
  }

  /** Closes a tab; closing the active one focuses its right neighbour, else its left one. */
  close(key: number) {
    const index = this.list.findIndex((tab) => tab.key === key);
    if (index < 0) return;
    this.list.splice(index, 1);
    if (!this.list.length) this.shown = false;
    if (this.activeKey === key) this.activeKey = (this.list[index] ?? this.list[index - 1])?.key ?? null;
  }

  private find(key: number) {
    return this.list.find((tab) => tab.key === key);
  }
}
