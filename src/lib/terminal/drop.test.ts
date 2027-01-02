import { expect, test } from "vitest";
import { shellPaths } from "./drop";

test("dropped paths are escaped, space-separated and never end the line", () => {
  expect(shellPaths(["/tmp/a.txt", "/tmp/Ekran Görüntüsü (1).png"])).toBe(
    "/tmp/a.txt /tmp/Ekran\\ Görüntüsü\\ \\(1\\).png ",
  );
  expect(shellPaths(["/tmp/it's $HOME;&.txt"])).toBe("/tmp/it\\'s\\ \\$HOME\\;\\&.txt ");
  expect(shellPaths(["/tmp/a\nrm\x1b"])).toBe("/tmp/a$'\\x0a'rm$'\\x1b' ");
});
