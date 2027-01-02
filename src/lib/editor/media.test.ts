import { expect, test } from "vitest";
import { mediaKind } from "./media";

test("names images by their extension in any case, and nothing else", () => {
  for (const name of ["a.png", "a.jpg", "a.jpeg", "a.gif", "a.webp", "a.ico", "a.bmp", "a.PNG"])
    expect(mediaKind(`/x/${name}`)).toBe("image");
  for (const name of ["a.svg", "a.txt", "png", "a.png/b"]) expect(mediaKind(`/x/${name}`)).toBeUndefined();
});
