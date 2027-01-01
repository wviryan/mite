import { expect, test } from "vitest";
import { baseName, parentOf, relativeTo } from "./paths";

test("a path splits into its parent folder and its name, the parent empty when there is none", () => {
  const split = (path: string) => [parentOf(path), baseName(path)];

  expect(split("/a/b/c.ts")).toEqual(["/a/b", "c.ts"]);
  expect(split("/a")).toEqual(["", "a"]);
  expect(split("c.ts")).toEqual(["", "c.ts"]);
});

test("a path under a folder is named from that folder", () => {
  expect(relativeTo("/a/b/c.ts", "/a")).toBe("b/c.ts");
});
