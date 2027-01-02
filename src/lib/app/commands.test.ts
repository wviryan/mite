import { expect, test } from "vitest";
import handler from "../../../src-tauri/src/lib.rs?raw";

const sources = import.meta.glob<string>(["/src/**/*.{ts,svelte}", "!**/*.test.ts"], {
  query: "?raw",
  import: "default",
  eager: true,
});

const backend = import.meta.glob<string>("/src-tauri/src/**/*.rs", { query: "?raw", import: "default", eager: true });

const calls = Object.values(sources).flatMap((source) =>
  [...source.matchAll(/\binvoke(?:<[^()]*>)?\(\s*"(\w+)"([^)]*)\)/g)].map(([, name, rest]) => ({ name, rest })),
);

test("every invoked command is registered in the Rust handler", () => {
  const list = handler.match(/\$\(\$callback\)\+!\[([^\]]*)\]/)![1];
  const registered = new Set([...list.matchAll(/\w+::(\w+)/g)].map((match) => match[1]));
  const invoked = calls.map((call) => call.name);

  expect(invoked).not.toEqual([]);
  expect(invoked.filter((name) => !registered.has(name))).toEqual([]);
});

test("every invoke passes the argument names its Rust command takes", () => {
  // Tauri fills these itself, so the frontend doesn't pass them.
  const injected = /(^|::)(State|AppHandle|WebviewWindow)$/;
  const camelCase = (name: string) => name.replace(/_(\w)/g, (_, letter: string) => letter.toUpperCase());
  const taken = new Map(
    Object.values(backend)
      .flatMap((source) => [
        ...source.matchAll(/#\[tauri::command[^\]]*\]\s*pub (?:async )?fn (\w+)(?:<[^>]*>)?\(([^)]*)\)/g),
      ])
      .map(([, name, params]) => [
        name,
        [...params.matchAll(/(\w+):(?!:)\s*&?([\w:]+)/g)]
          .filter(([, , type]) => !injected.test(type))
          .map(([, param]) => camelCase(param))
          .sort(),
      ]),
  );
  // The keys of the object literal after the command name; anything else there shows up as a wrong key.
  const passed = (rest: string) =>
    rest
      .replace(/[{}\s]/g, "")
      .split(",")
      .filter(Boolean)
      .map((entry) => entry.split(":")[0])
      .sort();

  expect(calls.map(({ name, rest }) => [name, passed(rest)])).toEqual(calls.map(({ name }) => [name, taken.get(name)]));
});
