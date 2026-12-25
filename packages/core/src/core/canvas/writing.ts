/**
 * Writing in a text card (文字卡片) of a canvas (白板). The text itself is an
 * editor's; here is only which card it is and what has come of it, for the
 * whole of it to be one step to undo and to be saved while it goes on.
 */
import type { Canvas, TextCard } from "./canvas-file.ts";
import type { Point } from "./geometry.ts";
import { nodeById } from "./on-canvas.ts";

export type Writing = {
  /** The card as it was before, or as a change made elsewhere left it since; a new one where it is to be, empty. */
  readonly card: TextCard;
  /** It was added to be written in: it is on the canvas only as long as something is. */
  readonly isNew: boolean;
  /** All there is in it now. */
  readonly text: string;
};

/** How large a new text card is, in canvas pixels. */
const NEW_CARD = { width: 280, height: 100 };

/** How far a new card is put from one in the very same place, in canvas pixels. */
const ASIDE = 20;

/** An empty text card with its middle at `middle`, to be added to `canvas` and written in; a little aside where it would hide one it lies right over. */
export const newTextCard = (id: string, middle: Point, { nodes }: Canvas): TextCard => {
  const taken = new Set(nodes.map(({ rect: { x, y } }) => `${x} ${y}`));
  let x = Math.round(middle.x - NEW_CARD.width / 2);
  let y = Math.round(middle.y - NEW_CARD.height / 2);
  while (taken.has(`${x} ${y}`)) {
    x += ASIDE;
    y += ASIDE;
  }
  return { id, kind: "text", text: "", color: undefined, rect: { x, y, ...NEW_CARD } };
};

/** What the changes made by writing in `card` are known by, to be one step. */
export const writingStep = ({ id }: TextCard): string => `text ${id}`;

/** The card being written in while `canvas` does not have it: a new one with nothing in it yet. */
export const draftOn = (canvas: Canvas, writing: Writing | undefined): TextCard | undefined =>
  writing !== undefined && writing.isNew && nodeById(canvas, writing.card.id) === undefined
    ? writing.card
    : undefined;
