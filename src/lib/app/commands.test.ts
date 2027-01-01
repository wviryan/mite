import { expect, test } from "vitest";
import handler from "../../../src-tauri/src/lib.rs?raw";

const sources = import.meta.glob<string>(["/src/**/*.{ts,svelte}", "!**/*.test.ts"], {
  query: "?raw",
  import: "default",
  eager: true,
});

test("every invoked command is registered in the Rust handler", () => {
  const list = handler.match(/\$\(\$callback\)\+!\[([^\]]*)\]/)![1];
  const registered = new Set([...list.matchAll(/\w+::(\w+)/g)].map((match) => match[1]));
  const invoked = Object.values(sources).flatMap((source) =>
    [...source.matchAll(/\binvoke(?:<[^()]*>)?\(\s*"(\w+)"/g)].map((match) => match[1]),
  );

  expect(invoked).not.toEqual([]);
  expect(invoked.filter((name) => !registered.has(name))).toEqual([]);
});
