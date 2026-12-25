/** What a new card (卡片) of a file is on a canvas (白板), before it is on it. */
import type { CanvasNode, FileCard } from "./canvas-file.ts";
import { SMALLEST } from "./drags.ts";
import { type Point, type Rect, rectAround, type Size } from "./geometry.ts";

/** How large a new card of a file is, in canvas pixels. */
export const FILE_CARD: Size = { width: 400, height: 400 };

/** A card of the file at `file`, a path of the vault, with its middle at `middle`. */
export const newFileCard = (
  id: string,
  file: string,
  middle: Point,
  size: Size = FILE_CARD,
): FileCard => ({
  id,
  kind: "file",
  file,
  subpath: undefined,
  color: undefined,
  rect: rectAround(middle, size),
});

/**
 * How large a new card of an image is that has `width` by `height` pixels:
 * as large as it, made smaller to go in a new card, and never smaller than a
 * card may be. An image with no size of its own is as any other file.
 */
export const imageCardSize = ({ width, height }: Size): Size => {
  if (!(width > 0 && height > 0)) return FILE_CARD;
  const scale = Math.min(1, FILE_CARD.width / width, FILE_CARD.height / height);
  return {
    width: Math.max(SMALLEST.width, Math.round(width * scale)),
    height: Math.max(SMALLEST.height, Math.round(height * scale)),
  };
};

/** How far a new card is put from one in the very same place, or from the one before of several, in canvas pixels. */
export const ASIDE = 20;

/** `rect`, or a little aside of it where a card there would hide one of `nodes` it lies right over. */
export const placedAside = (rect: Rect, nodes: readonly CanvasNode[]): Rect => {
  const taken = new Set(nodes.map(({ rect: { x, y } }) => `${x} ${y}`));
  let { x, y } = rect;
  while (taken.has(`${x} ${y}`)) {
    x += ASIDE;
    y += ASIDE;
  }
  return { ...rect, x, y };
};

/** What the changes that add the card `id` are known by, to be one step. */
export const addingStep = (id: string): string => `add ${id}`;
