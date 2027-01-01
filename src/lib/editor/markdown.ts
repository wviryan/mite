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

export const renderMarkdown = (text: string): string => markdown.render(text);
