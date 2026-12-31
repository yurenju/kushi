/**
 * An edge (連線) drawn from a card and let go on empty canvas (白板): the
 * card it is to go to is asked for. Until one is chosen nothing is on the
 * canvas; the line stays, with a frame at its end where the card would be.
 */
import { FILE_CARD } from "./adding.ts";
import type { Edge, Side } from "./canvas-file.ts";
import type { CanvasState } from "./canvas-state.ts";
import { type EdgePath, edgePath, facing, joinedAt } from "./edge-path.ts";
import type { Point, Rect } from "./geometry.ts";
import { nodeById } from "./on-canvas.ts";
import { TEXT_CARD } from "./writing.ts";

export type Extending = {
  /** The id the edge is to have. */
  readonly edge: string;
  readonly from: { readonly node: string; readonly side: Side };
  /** The canvas point it was let go at, and the side of the new card whose middle is there. */
  readonly to: Point;
  readonly side: Side;
  /** The kind of card the frame is of: the one the menu is at. */
  readonly adds: "text" | "file";
  /** Whether that kind was chosen: which file is asked now. */
  readonly settled: boolean;
};

/** The edge `id`, drawn from a side of the node at `start`, was let go at `to`. */
export const extendingFrom = (
  id: string,
  from: Extending["from"],
  start: Rect,
  to: Point,
): Extending => ({
  edge: id,
  from,
  to,
  side: facing({ ...to, width: 0, height: 0 }, start),
  adds: "text",
  settled: false,
});

/** Where the new card would be: joined at the same point, however large its kind is. */
export const placeOf = ({ to, side, adds }: Extending): Rect =>
  joinedAt(to, side, adds === "text" ? TEXT_CARD : FILE_CARD);

/** The edge to the new card `node`. */
export const edgeTo = ({ edge, from, side }: Extending, node: string): Edge => ({
  id: edge,
  from: { ...from, arrow: false },
  to: { node, side, arrow: true },
  color: undefined,
  label: "",
});

/** Where the line runs meanwhile; undefined while nothing is asked. */
export const extendedLine = ({ canvas, extending }: CanvasState): EdgePath | undefined => {
  const from = extending && nodeById(canvas, extending.from.node);
  return from && edgePath(edgeTo(extending, ""), from.rect, placeOf(extending));
};
