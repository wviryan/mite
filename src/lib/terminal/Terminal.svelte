<script lang="ts">
  import { Channel, invoke } from "@tauri-apps/api/core";
  import { FitAddon } from "@xterm/addon-fit";
  import { Terminal } from "@xterm/xterm";
  import "@xterm/xterm/css/xterm.css";
  import { untrack } from "svelte";
  import { register } from "../keys/commands";
  import { fontStack, settings } from "../settings/settings.svelte";
  let { cwd, active, onexit }: { cwd: string; active: boolean; onexit: () => void } = $props();

  let host: HTMLDivElement;
  let term: Terminal | undefined;
  const fit = new FitAddon();

  /** Shift+Enter sends ESC+CR, which Claude Code and zsh read as a newline instead of submit. */
  function shiftEnterAsNewline(term: Terminal, send: (data: string) => void) {
    term.attachCustomKeyEventHandler((event) => {
      const shiftEnter = event.key === "Enter" && event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey;
      if (!shiftEnter) return true;
      // xterm sees keydown, keypress and keyup; all are kept from it so only one ESC+CR goes out.
      if (event.type === "keydown") send("\x1b\r");
      return false;
    });
  }

  // One login shell per terminal, killed when the tab closes. `onexit` is called when the shell exits with 0;
  // any other code is written to the terminal, which stays open.
  $effect(() => {
    // xterm draws on a canvas, which can't resolve a CSS variable.
    const css = getComputedStyle(document.documentElement);
    const color = (name: string) => css.getPropertyValue(name).trim();
    const terminal = new Terminal({
      fontFamily: untrack(() => fontStack(settings["code.font"])),
      fontSize: untrack(() => settings["terminal.fontSize"]),
      cursorBlink: true,
      theme: { background: color("--bg"), foreground: color("--code-text"), cursor: color("--accent") },
    });
    terminal.loadAddon(fit);
    terminal.open(host);
    fit.fit();
    term = terminal;

    let id: number | undefined;
    let closed = false;
    // The backend forgets an exited shell, so nothing more is sent to it.
    let exited = false;
    const running = () => id !== undefined && !exited;
    const send = (data: string) => running() && invoke("pty_write", { id, data });
    // Output and, after it, the exit code share one channel, which delivers in the order sent.
    const onData = new Channel<ArrayBuffer | { exit: number }>();
    onData.onmessage = (message) => {
      if (!("exit" in message)) return terminal.write(new Uint8Array(message));
      exited = true;
      if (message.exit === 0) onexit();
      else terminal.write(`\r\n[process exited ${message.exit}]\r\n`);
    };
    shiftEnterAsNewline(terminal, send);
    terminal.onData(send);
    terminal.onResize(({ cols, rows }) => running() && invoke("pty_resize", { id, cols, rows }));

    invoke<number>("pty_spawn", { cwd, cols: terminal.cols, rows: terminal.rows, onData })
      .then((spawned) => {
        id = spawned;
        if (closed) invoke("pty_kill", { id });
      })
      .catch((error) => terminal.write(`\r\n${error}\r\n`));

    // Hidden terminals have no size, so the fit addon leaves them as they are until they show again.
    const resizes = new ResizeObserver(() => fit.fit());
    resizes.observe(host);

    return () => {
      closed = true;
      resizes.disconnect();
      if (id !== undefined) invoke("pty_kill", { id });
      terminal.dispose();
    };
  });

  $effect(() => {
    const size = settings["terminal.fontSize"];
    const family = fontStack(settings["code.font"]);
    if (!term) return;
    term.options.fontSize = size;
    term.options.fontFamily = family;
    fit.fit();
  });

  // Only the shown terminal takes the keyboard and Cmd+K; with none shown, Cmd+K is left to the editor.
  $effect(() => {
    if (!active) return;
    term?.focus();
    return register("terminal.clear", () => {
      // A full-screen program (vim, less) isn't told to redraw, so clearing would leave its screen broken.
      if (term?.buffer.active.type === "normal") term.clear();
    });
  });
</script>

<div bind:this={host} class={{ hidden: !active }}></div>

<style>
  div {
    min-height: 0;
    padding: 4px 0 0 8px;
  }

  .hidden {
    display: none;
  }
</style>
