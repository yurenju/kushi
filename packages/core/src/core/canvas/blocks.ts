/** The cards of a canvas (白板) as blocks of colour, for when it is zoomed out too far to read any. */
import { type Canvas, type CanvasColor, isCard } from "./canvas-file.ts";
import type { Rect } from "./geometry.ts";
import { groupFinder } from "./on-canvas.ts";

export type Block = {
  /** The card's id. */
  readonly id: string;
  readonly rect: Rect;
  readonly color: CanvasColor | undefined;
};

/**
 * Each card as a block, in their order: of its own colour, or else of the
 * colour of the group (群組) its middle is in, the one on top, so that the
 * areas of a canvas can be told apart.
 */
export const blocksOf = (canvas: Canvas): readonly Block[] => {
  const groupOf = groupFinder(canvas);
  return canvas.nodes
    .filter(isCard)
    .map((card) => ({
      id: card.id,
      rect: card.rect,
      color: card.color ?? groupOf(card.rect)?.color,
    }));
};
