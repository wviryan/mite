/** What a media tab shows. The backend keeps the same extensions, with svg, in `MEDIA` (src-tauri/src/fs.rs). */
export type MediaKind = "image" | "audio" | "video" | "pdf";

const extensions: Record<MediaKind, string[]> = {
  image: ["png", "jpg", "jpeg", "gif", "webp", "ico", "bmp"],
  audio: ["mp3", "m4a", "aac", "wav", "flac", "ogg", "opus"],
  video: ["mp4", "m4v", "mov", "webm"],
  pdf: ["pdf"],
};

const kinds = new Map(
  Object.entries(extensions).flatMap(([kind, names]) => names.map((name) => [name, kind as MediaKind] as const)),
);

/** Whether `path` names an SVG file, which opens as text shown rendered. */
export function isSvg(path: string): boolean {
  return /\.svg$/i.test(path);
}

/** The kind of media `path` names by its extension, undefined for any other file. */
export function mediaKind(path: string): MediaKind | undefined {
  return kinds.get(/\.([^./]+)$/.exec(path)?.[1].toLowerCase() ?? "");
}

/** `to`, kept within 1/16 to 64, though never pushed back past `from` when a fitted image starts outside that. */
function limitZoom(from: number, to: number): number {
  return Math.min(Math.max(to, Math.min(from, 1 / 16)), Math.max(from, 64));
}

/** The next zoom from `scale` (1 is actual size), in or out: a power of two, so enlarged pixels stay even. */
export function zoomStep(scale: number, direction: 1 | -1): number {
  const exact = Math.log2(scale);
  return limitZoom(scale, 2 ** (direction > 0 ? Math.floor(exact) + 1 : Math.ceil(exact) - 1));
}

/** The zoom after a pinch that began at `scale` has spread the fingers by `factor`. */
export function pinchZoom(scale: number, factor: number): number {
  return limitZoom(scale, scale * factor);
}
