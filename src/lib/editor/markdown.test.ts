import { expect, test, vi } from "vitest";
import { renderMarkdown } from "./markdown";

vi.mock("@tauri-apps/api/core", () => ({ convertFileSrc: (path: string) => `asset:${path}` }));

const render = (text: string) => renderMarkdown(text, "/repo/docs");

test("Markdown renders to HTML", () => {
  expect(render("# Title\n\n| a |\n|---|\n| b |").html).toMatch(/<h1>Title<\/h1>[\s\S]*<table>/);
});

// The page can call into Rust, so nothing in a file may run there.
test("raw HTML and script links in a file stay text", () => {
  const html = render("<img src=x onerror=alert(1)>\n\n[run](javascript:alert(1))").html;
  expect(html).not.toMatch(/<img|<a /);
});

test("a list item starting with [ ] or [x] shows a checkbox", () => {
  const html = render("- [ ] open\n- [x] done\n- plain\n\nin [ ] text").html;
  expect(html.match(/type="checkbox"[^>]*>/g)).toEqual([
    'type="checkbox" tabindex="-1">',
    'type="checkbox" tabindex="-1" checked>',
  ]);
  expect(html).not.toMatch(/\[x\]|\[ \] open/);
  expect(html).toContain("in [ ] text");
});

test("a local image loads through the asset protocol and is collected", () => {
  const { html, images } = render("![a](../img/my%20cat.png#dark) ![b](<shot 1.png>) ![c](/tmp/c.png)");
  expect(images).toEqual(["/repo/img/my cat.png", "/repo/docs/shot 1.png", "/tmp/c.png"]);
  expect(html).toContain('src="asset:/repo/img/my cat.png"');
});

test("a remote or data image stays as written", () => {
  const { html, images } = render("![a](https://x.test/a.png) ![b](//x.test/b.png) ![c](data:image/png;base64,AA==)");
  expect(images).toEqual([]);
  expect(html).toContain('src="https://x.test/a.png"');
  expect(html).toContain('src="//x.test/b.png"');
  expect(html).toContain('src="data:image/png;base64,AA=="');
});
