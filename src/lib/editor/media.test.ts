import { expect, test } from "vitest";
import { mediaKind } from "./media";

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
