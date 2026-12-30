import { register } from "../keys/commands";

/** A terminal tab; its shell lives in the Terminal component mounted for it, keyed by `key`. */
export type TerminalTab = { key: number; title: string };

/** Open terminal tabs and the focused one. */
export class Terminals {
  list = $state<TerminalTab[]>([]);
  activeKey = $state<number | null>(null);
  private next = 1;

  /** Adds a terminal tab and focuses it. */
  add() {
    const key = this.next++;
    this.list.push({ key, title: `Terminal ${key}` });
    this.activeKey = key;
  }

  focus(key: number) {
    this.activeKey = key;
  }

  /** Closes a tab; closing the active one focuses its right neighbour, else its left one. */
  close(key: number) {
    const index = this.list.findIndex((tab) => tab.key === key);
    if (index < 0) return;
    this.list.splice(index, 1);
    if (this.activeKey === key) this.activeKey = (this.list[index] ?? this.list[index - 1])?.key ?? null;
  }
}

export const terminals = new Terminals();

register("terminal.newTab", () => terminals.add());
