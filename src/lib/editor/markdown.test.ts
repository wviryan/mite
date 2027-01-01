import { expect, test } from "vitest";
import { renderMarkdown } from "./markdown";

test("Markdown renders to HTML", () => {
  expect(renderMarkdown("# Title\n\n| a |\n|---|\n| b |")).toMatch(/<h1>Title<\/h1>[\s\S]*<table>/);
});

// The page can call into Rust, so nothing in a file may run there.
test("raw HTML and script links in a file stay text", () => {
  const html = renderMarkdown("<img src=x onerror=alert(1)>\n\n[run](javascript:alert(1))");
  expect(html).not.toMatch(/<img|<a /);
});
