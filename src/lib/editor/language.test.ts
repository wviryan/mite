import { expect, test } from "vitest";
import { languageFor } from "./language";

test("picks the language from the file name", () => {
  expect(languageFor("/src/main.ts")?.name).toBe("TypeScript");
  expect(languageFor("/src/Main.kt")?.name).toBe("Kotlin");
  expect(languageFor("/src/Main.java")?.name).toBe("Java");
  expect(languageFor("/src/App.svelte")?.name).toBe("Svelte");
});

test("an unknown extension has no language", () => {
  expect(languageFor("/notes.xyz")).toBeNull();
});
