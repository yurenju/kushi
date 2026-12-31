/** Converting an image to WebP (轉成 WebP): which can be, how large they become, and what they are called. */
import { splitExtension } from "../vault/note-path.ts";
import { imageMimeTypeOf } from "../vault/image-file.ts";

/** The most pixels a WebP has on a side; the format has no way to write more. */
export const MOST_WEBP_EDGE = 16383;

/** The least that can be set for the longer side. */
export const LEAST_MAX_EDGE = 320;

/** The most pixels the longer side is to have, or `original`: never scaled down. */
export type MaxEdge = number | "original";

/** For a vault that says nothing of it. */
export const DEFAULT_MAX_EDGE = 2560;

export const isMaxEdge = (value: unknown): value is MaxEdge =>
  value === "original" ||
  (typeof value === "number" &&
    Number.isInteger(value) &&
    value >= LEAST_MAX_EDGE &&
    value <= MOST_WEBP_EDGE);

export type PixelSize = { readonly width: number; readonly height: number };

/**
 * How large an image of `size` is as a WebP: scaled down for its longer side
 * to be `maxEdge` at most, never up. Undefined when no WebP is that large.
 */
export const sizeAsWebp = (size: PixelSize, maxEdge: MaxEdge): PixelSize | undefined => {
  const longer = Math.max(size.width, size.height);
  if (maxEdge === "original" || longer <= maxEdge) {
    return longer > MOST_WEBP_EDGE ? undefined : size;
  }
  const scaled = (side: number) => Math.max(1, Math.round((side * maxEdge) / longer));
  return { width: scaled(size.width), height: scaled(size.height) };
};

/** GIF may be animated and SVG is no pixels: they would lose what they are. */
const CONVERTED: ReadonlySet<string | undefined> = new Set([
  "image/png",
  "image/jpeg",
  "image/bmp",
  "image/avif",
]);

/** Whether the image at `path` is of a kind that can be converted, by its extension. */
export const becomesWebp = (path: string): boolean => CONVERTED.has(imageMimeTypeOf(path));

/** What the image called `name` is called as a WebP. */
export const webpNameOf = (name: string): string => `${splitExtension(name)[0]}.webp`;
