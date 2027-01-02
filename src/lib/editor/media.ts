/** What a media tab shows. */
export type MediaKind = "image";

const kinds = new Map<string, MediaKind>(
  ["png", "jpg", "jpeg", "gif", "webp", "ico", "bmp"].map((extension) => [extension, "image"]),
);

/** The kind of media `path` names by its extension, undefined for any other file. */
export function mediaKind(path: string): MediaKind | undefined {
  return kinds.get(/\.([^./]+)$/.exec(path)?.[1].toLowerCase() ?? "");
}
