import { expect, test } from "vitest";
import { mediaKind, pinchZoom, zoomStep } from "./media";

test("names images, audio, video and PDFs by their extension in any case, and nothing else", () => {
  const kinds = {
    image: ["png", "jpg", "jpeg", "gif", "webp", "ico", "bmp", "PNG"],
    audio: ["mp3", "m4a", "aac", "wav", "flac", "ogg", "opus", "MP3"],
    video: ["mp4", "m4v", "mov", "webm", "MOV"],
    pdf: ["pdf", "PDF"],
  };
  for (const [kind, extensions] of Object.entries(kinds))
    for (const extension of extensions) expect(mediaKind(`/x/a.${extension}`)).toBe(kind);
  for (const name of ["a.svg", "a.txt", "png", "a.png/b"]) expect(mediaKind(`/x/${name}`)).toBeUndefined();
});

test("zooming an image steps through powers of two from any fitted size, within limits", () => {
  expect([zoomStep(1, 1), zoomStep(1, -1), zoomStep(0.37, 1), zoomStep(0.37, -1)]).toEqual([2, 0.5, 0.5, 0.25]);
  expect([zoomStep(64, 1), zoomStep(1 / 16, -1), zoomStep(0.01, -1)]).toEqual([64, 1 / 16, 0.01]);
});

test("pinching an image scales it by the fingers' spread, within the same limits", () => {
  expect([pinchZoom(2, 1.5), pinchZoom(32, 4), pinchZoom(0.125, 0.1), pinchZoom(0.01, 0.5)]).toEqual([
    3, 64, 0.0625, 0.01,
  ]);
});
