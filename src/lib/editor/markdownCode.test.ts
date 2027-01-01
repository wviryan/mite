import { expect, test } from "vitest";
import { languageForFence } from "./language";
import { colorSpans } from "./markdownCode";

test("a code block keeps its exact text and gets colour classes", async () => {
  const js = (await languageForFence("js")!.load()).language;
  const code = 'const a = 1;\n\n  // <script>\nf("c");\n';
  const spans = colorSpans(code, js);
  expect(spans.map(([text]) => text).join("")).toBe(code);
  expect(spans.find(([text]) => text === "const")?.[1]).toBeTruthy();
});
