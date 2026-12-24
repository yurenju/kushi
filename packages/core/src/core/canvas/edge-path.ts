/** The line an edge (連線) is drawn as: from side to side, leaving and arriving straight. */
import type { Edge, Side } from "./canvas-file.ts";
import { boundsOf, centerOf, distance, type Point, type Rect } from "./geometry.ts";

export type EdgePath = {
  readonly start: Point;
  readonly end: Point;
  /** The two control points of the Bézier curve between them. */
  readonly controls: readonly [Point, Point];
  /** The point half way along the curve, where its text goes. */
  readonly middle: Point;
  /** The three corners of each arrow, its tip first. */
  readonly startArrow: readonly Point[] | undefined;
  readonly endArrow: readonly Point[] | undefined;
  /** An area that holds the whole curve. */
  readonly bounds: Rect;
};

/** Which way each side faces. */
const OUTWARD: Readonly<Record<Side, Point>> = {
  top: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
  bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
};

const middleOf = (rect: Rect, side: Side): Point => {
  const center = centerOf(rect);
  return {
    x: center.x + (OUTWARD[side].x * rect.width) / 2,
    y: center.y + (OUTWARD[side].y * rect.height) / 2,
  };
};

/** The side of `rect` facing `other`, along the axis they are further apart on. */
const facing = (rect: Rect, other: Rect): Side => {
  const [a, b] = [centerOf(rect), centerOf(other)];
  const across = Math.abs(b.x - a.x) - (rect.width + other.width) / 2;
  const down = Math.abs(b.y - a.y) - (rect.height + other.height) / 2;
  if (across >= down) return b.x >= a.x ? "right" : "left";
  return b.y >= a.y ? "bottom" : "top";
};

/** The arrow whose tip is at `tip`, on a side facing `outward`. */
const arrowAt = (tip: Point, outward: Point, size: number): readonly Point[] => {
  const back = { x: tip.x + outward.x * size, y: tip.y + outward.y * size };
  const half = size * 0.55;
  return [
    tip,
    { x: back.x - outward.y * half, y: back.y + outward.x * half },
    { x: back.x + outward.y * half, y: back.y - outward.x * half },
  ];
};

/** How far the curve goes straight out of a side, at least, in canvas pixels. */
const MIN_REACH = 60;

/** How large an arrow is, in canvas pixels. */
const ARROW_SIZE = 14;

/** The line of `edge` between the nodes at `from` and `to`; a side the file leaves out is the one facing the other. */
export const edgePath = (edge: Edge, from: Rect, to: Rect): EdgePath => {
  const outFrom = OUTWARD[edge.from.side ?? facing(from, to)];
  const outTo = OUTWARD[edge.to.side ?? facing(to, from)];
  const start = middleOf(from, edge.from.side ?? facing(from, to));
  const end = middleOf(to, edge.to.side ?? facing(to, from));
  const reach = Math.max(MIN_REACH, distance(start, end) * 0.4);
  const a = { x: start.x + outFrom.x * reach, y: start.y + outFrom.y * reach };
  const b = { x: end.x + outTo.x * reach, y: end.y + outTo.y * reach };
  const half = (p: number, q: number, r: number, s: number) => (p + 3 * q + 3 * r + s) / 8;
  const points = [start, a, b, end].map((point) => ({ ...point, width: 0, height: 0 }));
  return {
    start,
    end,
    controls: [a, b],
    middle: { x: half(start.x, a.x, b.x, end.x), y: half(start.y, a.y, b.y, end.y) },
    startArrow: edge.from.arrow ? arrowAt(start, outFrom, ARROW_SIZE) : undefined,
    endArrow: edge.to.arrow ? arrowAt(end, outTo, ARROW_SIZE) : undefined,
    // A Bézier curve never leaves the hull of its four points.
    bounds: boundsOf(points) ?? { ...start, width: 0, height: 0 },
  };
};

/** How a text is written on an edge, in canvas pixels, as the styles have it (`.canvas-edge-label`). */
const LABEL = { width: 240, padding: 8, line: 20, character: 13 };

/** An area that holds all of an edge's text `label`, around `middle`; undefined for an edge without one. */
export const labelArea = (label: string, { x, y }: Point): Rect | undefined => {
  if (label === "") return undefined;
  // As if every character were as wide as a Chinese one: more lines than it takes, never fewer.
  const perLine = Math.floor((LABEL.width - 2 * LABEL.padding) / LABEL.character);
  const lines = label
    .split("\n")
    .reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / perLine)), 0);
  const height = lines * LABEL.line;
  return { x: x - LABEL.width / 2, y: y - height / 2, width: LABEL.width, height };
};
