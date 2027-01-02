<script lang="ts">
  import { Channel } from "@tauri-apps/api/core";
  import { FitAddon } from "@xterm/addon-fit";
  import { SearchAddon } from "@xterm/addon-search";
  import { WebLinksAddon } from "@xterm/addon-web-links";
  import { WebglAddon } from "@xterm/addon-webgl";
  import { type ILink, Terminal } from "@xterm/xterm";
  import "@xterm/xterm/css/xterm.css";
  import { untrack } from "svelte";
  import { register } from "../keys/commands";
  import { fontStack, settings } from "../settings/settings.svelte";
  import { checkIsFile, openUrl, killPty, resizePty, spawnPty, writePty, writePtyBytes } from "./api";
  import { onDropFiles, shellPaths } from "./drop";
  import { Find } from "./find.svelte";
  import FindBar from "./FindBar.svelte";
  import { keySequence, scrollEnd } from "./keys";
  import { findPathLinks, resolvePath, wrappedText } from "./links";
  import { lineCounter } from "./wheel";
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
  // One more than the 1000 it counts, so a count above that is known to be cut off.
  const search = new SearchAddon({ highlightLimit: 1001 });
  let finding = $state(false);
  const finder = new Find();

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
    if (event.metaKey) openUrl(url).catch(console.error);
  }

  /** Links the paths that name a file, relative ones from the folder the shell started in. */
  function linkPaths(term: Terminal) {
    term.registerLinkProvider({
      provideLinks(row, provide) {
        const buffer = term.buffer.active;
        const { text, cells } = wrappedText((index) => buffer.getLine(index), row - 1);
        const links = findPathLinks(text).map(async ({ start, end, path, line, column }) => {
          const file = resolvePath(cwd, path);
          if (!(await checkIsFile(file))) return;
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

  function sendOwnKeys(term: Terminal, send: (data: string) => void) {
    term.attachCustomKeyEventHandler((event) => {
      const data = keySequence(event);
      const end = scrollEnd(event);
      if (data === undefined && end === undefined) return true;
      // xterm sees keydown, keypress and keyup; all are kept from it so the press is handled only once.
      if (event.type === "keydown") {
        // The browser would also move the cursor in xterm's hidden textarea.
        event.preventDefault();
        if (data !== undefined) send(data);
        else if (end === "top") term.scrollToTop();
        else term.scrollToBottom();
      }
      return false;
    });
  }

  /** A program that takes the wheel (Claude Code, vim, less) gets one scroll step per line of trackpad travel. xterm
   * would send one per event and slow the trackpad to 30%, so each line goes back to it as a one-line wheel event,
   * which it encodes as the program asked. */
  function scrollByLine(term: Terminal) {
    const count = lineCounter();
    term.attachCustomWheelEventHandler((event) => {
      // X10 mouse mode reports no wheel, so its scrollback still scrolls as usual.
      const mouse = term.modes.mouseTrackingMode;
      const taken = (mouse !== "none" && mouse !== "x10") || term.buffer.active.type === "alternate";
      if (!taken || event.shiftKey || event.deltaMode !== WheelEvent.DOM_DELTA_PIXEL) return true;
      const screen = term.element!.querySelector(".xterm-screen")!;
      const lineHeight = screen.clientHeight / term.rows;
      // No height, no lines to count: xterm handles the event itself.
      if (!(lineHeight > 0 && Number.isFinite(lineHeight))) return true;
      event.preventDefault();
      const lines = count(event.deltaY, lineHeight);
      const { clientX, clientY, ctrlKey, altKey, metaKey } = event;
      for (let line = 0; line < Math.abs(lines); line++) {
        event.target!.dispatchEvent(
          new WheelEvent("wheel", {
            ...{ clientX, clientY, ctrlKey, altKey, metaKey, bubbles: true, cancelable: true },
            deltaY: Math.sign(lines),
            deltaMode: WheelEvent.DOM_DELTA_LINE,
          }),
        );
      }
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
      scrollback: 10_000,
      // The search addon's match highlights need it.
      allowProposedApi: true,
      // Links a program marks itself (OSC 8).
      linkHandler: { activate: openWeb },
      theme: {
        ...ansi,
        background: color("--bg"),
        foreground: color("--code-text"),
        cursor: color("--accent"),
        selectionBackground: color("--text-selection"),
      },
    });
    terminal.loadAddon(fit);
    terminal.loadAddon(search);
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
    const send = (data: string) => running() && writePty(id!, data);
    // Output and, after it, the exit code share one channel, which delivers in the order sent.
    const onData = new Channel<ArrayBuffer | { exit: number }>();
    onData.onmessage = (message) => {
      if (!("exit" in message)) return terminal.write(new Uint8Array(message));
      exited = true;
      if (message.exit === 0) onexit();
      else terminal.write(`\r\n[process exited ${message.exit}]\r\n`);
    };
    sendOwnKeys(terminal, send);
    scrollByLine(terminal);
    reportSignals(terminal);
    terminal.onData(send);
    terminal.onBinary((data) => running() && writePtyBytes(id!, data));
    // A paste, so a program that asked for bracketed paste (zsh, Claude Code) takes it as one.
    onDropFiles(host, (paths) => {
      terminal.paste(shellPaths(paths));
      terminal.focus();
    });
    terminal.onResize(({ cols, rows }) => running() && resizePty(id!, cols, rows));

    spawnPty(cwd, terminal.cols, terminal.rows, onData)
      .then((spawned) => {
        id = spawned;
        if (closed) killPty(id);
      })
      .catch((error) => terminal.write(`\r\n${error}\r\n`));

    // Hidden terminals have no size, so the fit addon leaves them as they are until they show again.
    const resizes = new ResizeObserver(() => fit.fit());
    resizes.observe(host);

    return () => {
      closed = true;
      resizes.disconnect();
      if (id !== undefined) killPty(id);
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

  function find() {
    // A selection within one line is what to look for, as in the editor.
    const selected = term?.getSelection();
    finder.open(selected && !selected.includes("\n") ? selected : undefined);
    finding = true;
  }

  function closeFind() {
    finding = false;
    search.clearDecorations();
    term?.focus();
  }

  // Only the shown terminal takes the keyboard, Cmd+K and Cmd+F; with none shown, both are left to the editor.
  $effect(() => {
    if (!active) return;
    term?.focus();
    const unregister = [
      register("terminal.clear", () => {
        // A full-screen program (vim, less) isn't told to redraw, so clearing would leave its screen broken.
        if (term?.buffer.active.type === "normal") term.clear();
      }),
      register("terminal.find", () => untrack(find)),
    ];
    return () => unregister.forEach((undo) => undo());
  });
</script>

<div class={["terminal", { hidden: !active }]}>
  <div class="host" bind:this={host} data-terminal></div>
  {#if finding}
    <FindBar {search} {finder} onclose={closeFind} />
  {/if}
</div>

<style>
  .terminal {
    display: grid;
    grid-template-rows: minmax(0, 1fr) auto;
    min-height: 0;
  }

  .host {
    min-height: 0;
    padding: 4px 0 0 8px;
  }

  .hidden {
    display: none;
  }

  /* xterm.css shows an arrow over the text and in mouse mode (Claude Code turns it on); a text cursor like Zed's,
     except over a link, where xterm's pointer stays. */
  .host :global(.xterm:not(.xterm-cursor-pointer)),
  .host :global(.xterm:not(.xterm-cursor-pointer) .xterm-viewport) {
    cursor: text;
  }
</style>
