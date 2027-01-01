import MarkdownIt from "markdown-it";

// The defaults are what keep a file from running script in this window: raw HTML is escaped and `javascript:` links
// aren't turned into links.
const markdown = new MarkdownIt();

export const renderMarkdown = (text: string): string => markdown.render(text);
