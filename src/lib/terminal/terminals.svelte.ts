import { register } from "../keys/commands";

/** A terminal tab; its shell lives in the Terminal component mounted for it, keyed by `key`. */
export type TerminalTab = { key: number; title: string };

/** Open terminal tabs, the focused one, and whether they fill the main area in place of the editor. */
export class Terminals {
  list = $state<TerminalTab[]>([]);
  activeKey = $state<number | null>(null);
  shown = $state(false);
  private next = 1;

  /** Adds a terminal tab, focuses it and shows the terminals. */
  add() {
    const key = this.next++;
    this.list.push({ key, title: `Terminal ${key}` });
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

  /** Closes a tab; closing the active one focuses its right neighbour, else its left one. */
  close(key: number) {
    const index = this.list.findIndex((tab) => tab.key === key);
    if (index < 0) return;
    this.list.splice(index, 1);
    if (!this.list.length) this.shown = false;
    if (this.activeKey === key) this.activeKey = (this.list[index] ?? this.list[index - 1])?.key ?? null;
  }
}

export const terminals = new Terminals();

register("terminal.newTab", () => terminals.add());
register("terminal.toggle", () => terminals.toggle());
