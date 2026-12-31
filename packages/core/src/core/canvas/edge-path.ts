/** The line an edge (連線) is drawn as: from side to side, leaving and arriving straight. */
import { type EdgeEnd, type Side, SIDES } from "./canvas-file.ts";
import {
  boundsOf,
  centerOf,
  distance,
  type Point,
  type Rect,
  rectAround,
  type Size,
} from "./geometry.ts";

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

/** The middle of the side `side` of `rect`, where an edge comes to it. */
export const sideMiddle = (rect: Rect, side: Side): Point => {
  const center = centerOf(rect);
  return {
    x: center.x + (OUTWARD[side].x * rect.width) / 2,
    y: center.y + (OUTWARD[side].y * rect.height) / 2,
  };
};

/** A place as large as `size` with the middle of its side `side` at `at`, to whole pixels. */
export const joinedAt = (at: Point, side: Side, size: Size): Rect =>
  rectAround(
    {
      x: at.x - (OUTWARD[side].x * size.width) / 2,
      y: at.y - (OUTWARD[side].y * size.height) / 2,
    },
    size,
  );

/** The side of `rect` facing `other`, along the axis they are further apart on. */
export const facing = (rect: Rect, other: Rect): Side => {
  const [a, b] = [centerOf(rect), centerOf(other)];
  const across = Math.abs(b.x - a.x) - (rect.width + other.width) / 2;
  const down = Math.abs(b.y - a.y) - (rect.height + other.height) / 2;
  if (across >= down) return b.x >= a.x ? "right" : "left";
  return b.y >= a.y ? "bottom" : "top";
};

/** The side of `rect` nearest to `at`, a point in it or outside. */
export const nearestSide = (rect: Rect, at: Point): Side => {
  const inside = {
    x: Math.min(Math.max(at.x, rect.x), rect.x + rect.width),
    y: Math.min(Math.max(at.y, rect.y), rect.y + rect.height),
  };
  const away = {
    top: Math.hypot(at.x - inside.x, at.y - rect.y),
    right: Math.hypot(at.x - rect.x - rect.width, at.y - inside.y),
    bottom: Math.hypot(at.x - inside.x, at.y - rect.y - rect.height),
    left: Math.hypot(at.x - rect.x, at.y - inside.y),
  } satisfies Record<Side, number>;
  return SIDES.reduce((best, side) => (away[side] < away[best] ? side : best));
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

/** What of an edge says how it is drawn between two places. */
type Ends = Readonly<Record<"from" | "to", Pick<EdgeEnd, "side" | "arrow">>>;

/** The line of `edge` between the nodes at `from` and `to`; a side the file leaves out is the one facing the other. */
export const edgePath = (edge: Ends, from: Rect, to: Rect): EdgePath => {
  const outFrom = OUTWARD[edge.from.side ?? facing(from, to)];
  const outTo = OUTWARD[edge.to.side ?? facing(to, from)];
  const start = sideMiddle(from, edge.from.side ?? facing(from, to));
  const end = sideMiddle(to, edge.to.side ?? facing(to, from));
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

/** `count` + 1 points along the curve, from its start to its end. */
export const pointsAlong = (
  { start, controls: [a, b], end }: EdgePath,
  count: number,
): readonly Point[] =>
  Array.from({ length: count + 1 }, (_, index) => {
    const t = index / count;
    const u = 1 - t;
    const [p, q, r, s] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
    return {
      x: p * start.x + q * a.x + r * b.x + s * end.x,
      y: p * start.y + q * a.y + r * b.y + s * end.y,
    };
  });

/** How far `at` is from the straight line between `a` and `b`. */
const distanceToLine = (at: Point, a: Point, b: Point): number => {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const length = dx * dx + dy * dy;
  const along = length === 0 ? 0 : ((at.x - a.x) * dx + (at.y - a.y) * dy) / length;
  const t = Math.min(1, Math.max(0, along));
  return distance(at, { x: a.x + t * dx, y: a.y + t * dy });
};

/** The most straight pieces a curve is measured as. */
const MOST_PIECES = 256;

/** How far `at` is from the curve, no more than about `off` from the truth. */
export const distanceToPath = (path: EdgePath, at: Point, off: number): number => {
  const { start, controls, end } = path;
  const [a, b] = controls;
  const bend = Math.max(
    Math.hypot(start.x - 2 * a.x + b.x, start.y - 2 * a.y + b.y),
    Math.hypot(a.x - 2 * b.x + end.x, a.y - 2 * b.y + end.y),
  );
  // A curve cut into n pieces is at most 3/4 of its bend, by n squared, from them.
  const pieces = Math.min(MOST_PIECES, Math.max(1, Math.ceil(Math.sqrt((0.75 * bend) / off))));
  const points = pointsAlong(path, pieces);
  return points.reduce((nearest, point, index) => {
    const next = points[index + 1];
    return next === undefined ? nearest : Math.min(nearest, distanceToLine(at, point, next));
  }, Infinity);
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
