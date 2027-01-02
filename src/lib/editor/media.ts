/** What a media tab shows. */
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
