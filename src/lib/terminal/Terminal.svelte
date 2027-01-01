<script lang="ts">
  import { Channel, invoke } from "@tauri-apps/api/core";
  import { FitAddon } from "@xterm/addon-fit";
  import { WebLinksAddon } from "@xterm/addon-web-links";
  import { WebglAddon } from "@xterm/addon-webgl";
  import { type ILink, Terminal } from "@xterm/xterm";
  import "@xterm/xterm/css/xterm.css";
  import { untrack } from "svelte";
  import { register } from "../keys/commands";
  import { fontStack, settings } from "../settings/settings.svelte";
  import { findPathLinks, resolvePath, wrappedText } from "./links";
  let {
    cwd,
    active,
    onexit,
    ontitle,
    onring,
    onopen,
  }: {
    cwd: string;
    active: boolean;
    onexit: () => void;
    ontitle: (title: string) => void;
    onring: () => void;
    onopen: (path: string, line?: number, column?: number) => void;
  } = $props();

  let host: HTMLDivElement;
  let term: Terminal | undefined;
  const fit = new FitAddon();

  // Zed's One Dark terminal colors, so Claude Code and other TUIs look as they do there.
  const ansi = {
    black: "#282c34",
    red: "#e06c75",
    green: "#98c379",
    yellow: "#e5c07b",
    blue: "#61afef",
    magenta: "#c678dd",
    cyan: "#56b6c2",
    white: "#abb2bf",
    brightBlack: "#636d83",
    brightRed: "#ea858b",
    brightGreen: "#aad581",
    brightYellow: "#ffd885",
    brightBlue: "#85c1ff",
    brightMagenta: "#d398eb",
    brightCyan: "#6ed5de",
    brightWhite: "#fafafa",
  };

  /** The GPU renderer draws box-drawing characters without gaps; if it can't start or loses its context, xterm's
   * default DOM renderer takes over. */
  function useWebgl(term: Terminal) {
    try {
      const webgl = new WebglAddon();
      webgl.onContextLoss(() => webgl.dispose());
      term.loadAddon(webgl);
    } catch {
      // No WebGL2: the DOM renderer stays.
    }
  }

  /** Only Cmd+click follows a link; a plain click stays the terminal's. */
  function openWeb(event: MouseEvent, url: string) {
    if (event.metaKey) invoke("open_url", { url }).catch(console.error);
  }

  /** Links the paths that name a file, relative ones from the folder the shell started in. */
  function linkPaths(term: Terminal) {
    term.registerLinkProvider({
      provideLinks(row, provide) {
        const buffer = term.buffer.active;
        const { text, cells } = wrappedText((index) => buffer.getLine(index), row - 1);
        const links = findPathLinks(text).map(async ({ start, end, path, line, column }) => {
          const file = resolvePath(cwd, path);
          if (!(await invoke<boolean>("is_file", { path: file }))) return;
          const from = cells[start];
          const to = cells[end - 1];
          return {
            text: text.slice(start, end),
            range: { start: { x: from.x, y: from.y }, end: { x: to.x + to.width - 1, y: to.y } },
            activate: (event: MouseEvent) => event.metaKey && onopen(file, line, column),
          } satisfies ILink;
        });
        void Promise.all(links).then((found) => provide(found.filter((link) => link !== undefined)));
      },
    });
  }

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

  /** Reports the title the program sets (OSC 0/2) and its calls for attention (BEL, OSC 9). */
  function reportSignals(term: Terminal) {
    term.onTitleChange((title) => ontitle(title));
    term.onBell(() => onring());
    term.parser.registerOscHandler(9, (data) => {
      // `9;4` is a progress report, not a notification.
      if (!data.startsWith("4;")) onring();
      return true;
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
      // Links a program marks itself (OSC 8).
      linkHandler: { activate: openWeb },
      theme: {
        ...ansi,
        background: color("--bg"),
        foreground: color("--code-text"),
        cursor: color("--accent"),
        selectionBackground: color("--selection"),
      },
    });
    terminal.loadAddon(fit);
    terminal.loadAddon(new WebLinksAddon(openWeb));
    linkPaths(terminal);
    terminal.open(host);
    useWebgl(terminal);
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
    reportSignals(terminal);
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

  /* xterm.css shows an arrow over the text and in mouse mode (Claude Code turns it on); a text cursor like Zed's,
     except over a link, where xterm's pointer stays. */
  div :global(.xterm:not(.xterm-cursor-pointer)),
  div :global(.xterm:not(.xterm-cursor-pointer) .xterm-viewport) {
    cursor: text;
  }
</style>
