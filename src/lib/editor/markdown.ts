import { convertFileSrc } from "@tauri-apps/api/core";
import MarkdownIt from "markdown-it";

// The defaults are what keep a file from running script in this window: raw HTML is escaped and `javascript:` links
// aren't turned into links.
const markdown = new MarkdownIt();

// A list item starting with "[ ]" or "[x]" gets a checkbox in place of the marker.
markdown.core.ruler.after("inline", "task-list", ({ tokens, Token }) => {
  for (let i = 2; i < tokens.length; i++) {
    const item = tokens[i - 2];
    const text = tokens[i].children?.[0];
    const marker = text?.type === "text" && /^\[([ xX])\] /.exec(text.content);
    if (!marker || item.type !== "list_item_open" || tokens[i - 1].type !== "paragraph_open") continue;
    const done = marker[1] !== " ";
    const box = new Token("html_inline", "", 0);
    box.content = `<input type="checkbox" tabindex="-1"${done ? " checked" : ""}> `;
    text.content = text.content.slice(marker[0].length);
    tokens[i].children!.unshift(box);
    item.attrJoin("class", done ? "task done" : "task");
  }
});

// An image file is loaded through the asset protocol, from the Markdown file's folder unless its path is absolute. Its
// path is collected, as the webview may only load it once it's allowed.
markdown.core.ruler.after("inline", "local-images", ({ tokens, env }) => {
  const { dir, images } = env as { dir: string; images: string[] };
  const base = `file://${dir.split("/").map(encodeURIComponent).join("/")}/`;
  for (const token of tokens.flatMap((token) => token.children ?? [])) {
    const src = token.type === "image" ? String(token.attrGet("src")) : "";
    // A scheme or "//" points elsewhere than a file.
    if (!src || /^([a-z][a-z\d+.-]*:|\/\/)/i.test(src)) continue;
    // As a URL, `..` is resolved and a trailing `?query` or `#fragment` dropped.
    const path = decodeURIComponent(new URL(src, base).pathname);
    images.push(path);
    token.attrSet("src", convertFileSrc(path));
  }
});

/** The HTML of a Markdown file in folder `dir`, and the local images it shows. */
export function renderMarkdown(text: string, dir: string): { html: string; images: string[] } {
  const images: string[] = [];
  return { html: markdown.render(text, { dir, images }), images };
}
