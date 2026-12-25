/**
 * What a pointer can take hold of on a canvas (白板) besides the cards: the
 * dots an edge (連線) is drawn from, the ends of the one selected, the thin
 * line of an edge, and the name and the border of a group (群組). How near is
 * near enough is counted on the screen, the same at every zoom.
 */
import {
  type Canvas,
  type CanvasNode,
  type Group,
  isCard,
  type Side,
  SIDES,
} from "./canvas-file.ts";
import type { DetailLevel } from "./detail.ts";
import { distanceToPath, sideMiddle } from "./edge-path.ts";
import { centerOf, contains, distance, type Point, type Rect } from "./geometry.ts";
import { cardAt, nodeById, placedEdges } from "./on-canvas.ts";
import { rectToScreen, toCanvas, toScreen, type View } from "./viewport.ts";

/** How far outside a side its dot is, past where the border is held to resize, and how near to it is on it, in pixels on the screen. */
const DOT_OUT = 15;
const DOT_REACH = 10;

/** How near an edge is near enough, in pixels on the screen. */
export const EDGE_REACH = 8;

/** An edge with its ends nearer than this is too small to be meant, as cards drawn as blocks would leave nothing around them. */
const EDGE_LEAST = 16;

/** How near its border a group is taken hold of, and dropped on by an edge. */
const BORDER_REACH = 6;
const BORDER_DROP = 10;

/** What is smaller on the screen has no dots, as it has no borders to hold. */
export const HELD_LEAST = 32;

/** The dot of a side: what an edge is drawn from. */
export type Dot = {
  readonly node: string;
  readonly side: Side;
  /** On the screen. */
  readonly at: Point;
};

/** An end of an edge, which can be taken to another card. */
export type EdgeHandle = {
  readonly edge: string;
  readonly end: "from" | "to";
  /** On the screen. */
  readonly at: Point;
};

/** The four dots around `node`, without those another card lies under. */
export const dotsAround = (canvas: Canvas, view: View, node: CanvasNode): readonly Dot[] => {
  const rect = rectToScreen(view, node.rect);
  if (Math.min(rect.width, rect.height) < HELD_LEAST) return [];
  const around = {
    x: rect.x - DOT_OUT,
    y: rect.y - DOT_OUT,
    width: rect.width + 2 * DOT_OUT,
    height: rect.height + 2 * DOT_OUT,
  };
  return SIDES.flatMap((side) => {
    const at = sideMiddle(around, side);
    const under = cardAt(canvas, toCanvas(view, at));
    return under === undefined || under.id === node.id ? [{ node: node.id, side, at }] : [];
  });
};

/** Whether `at` is on `node` or near enough for its dots to be on their way to. */
export const isAroundDots = (view: View, node: CanvasNode, at: Point): boolean => {
  const { x, y, width, height } = rectToScreen(view, node.rect);
  const out = DOT_OUT + DOT_REACH;
  return contains({ x: x - out, y: y - out, width: width + 2 * out, height: height + 2 * out }, at);
};

/** The two ends of the edge `id`, to be held; none while they are too close to tell apart. */
export const endsOf = (canvas: Canvas, view: View, id: string): readonly EdgeHandle[] => {
  const path = placedEdges(canvas).get(id)?.path;
  if (path === undefined) return [];
  const [start, end] = [toScreen(view, path.start), toScreen(view, path.end)];
  if (distance(start, end) < 2 * DOT_REACH) return [];
  return [
    { edge: id, end: "from", at: start },
    { edge: id, end: "to", at: end },
  ];
};

/** The one of `handles` the screen point `at` is on: the nearest. */
export const handleAt = <Handle extends { readonly at: Point }>(
  handles: readonly Handle[],
  at: Point,
): Handle | undefined => {
  const [nearest] = handles
    .filter((handle) => distance(handle.at, at) <= DOT_REACH)
    .toSorted((a, b) => distance(a.at, at) - distance(b.at, at));
  return nearest;
};

/** The edge at the screen point `at`: the nearest, and of those as near the one on top. */
export const edgeAt = (canvas: Canvas, view: View, at: Point): string | undefined => {
  const point = toCanvas(view, at);
  const reach = EDGE_REACH / view.zoom;
  let nearest: { readonly id: string; readonly away: number } | undefined;
  for (const [id, { path }] of placedEdges(canvas)) {
    const { x, y, width, height } = path.bounds;
    const around = {
      x: x - reach,
      y: y - reach,
      width: width + 2 * reach,
      height: height + 2 * reach,
    };
    if (!contains(around, point)) continue;
    if (distance(path.start, path.end) * view.zoom < EDGE_LEAST) continue;
    const away = distanceToPath(path, point, 0.5 / view.zoom);
    if (away <= reach && away <= (nearest?.away ?? Infinity)) nearest = { id, away };
  }
  return nearest?.id;
};

/** How large the name of a group is written, in canvas pixels: no smaller than 14 on the screen (`.canvas-group-label`). */
const NAME_LINE = 24;
const NAME_WIDTH = 240;

/** Where the name of `group` is written, or would be: over its start, or in its middle while cards are blocks. */
export const namePlace = ({ rect }: Group, detail: DetailLevel, zoom: number): Rect => {
  if (detail === "blocks") {
    const [width, height] = [NAME_WIDTH / zoom, NAME_LINE / zoom];
    const { x, y } = centerOf(rect);
    return { x: x - width / 2, y: y - height / 2, width, height };
  }
  const line = Math.max(NAME_LINE, NAME_LINE / zoom);
  return {
    x: rect.x,
    y: rect.y - line,
    width: Math.min(rect.width, NAME_WIDTH / Math.min(1, zoom)),
    height: line,
  };
};

const isNearBorder = (rect: Rect, { x, y }: Point, reach: number): boolean => {
  const wider = (by: number): Rect => ({
    x: rect.x - by,
    y: rect.y - by,
    width: Math.max(0, rect.width + 2 * by),
    height: Math.max(0, rect.height + 2 * by),
  });
  return contains(wider(reach), { x, y }) && !contains(wider(-reach), { x, y });
};

/** The group whose border is at the screen point `at`, the one on top. What is inside of it is empty canvas. */
export const groupAt = (canvas: Canvas, view: View, at: Point): string | undefined => {
  const point = toCanvas(view, at);
  return canvas.nodes.findLast(
    (node) => !isCard(node) && isNearBorder(node.rect, point, BORDER_REACH / view.zoom),
  )?.id;
};

/** What an edge let go at the screen point `at` would come to: the card there, or the group whose border or name is. */
export const dropAt = (
  canvas: Canvas,
  view: View,
  detail: DetailLevel,
  at: Point,
): CanvasNode | undefined => {
  const point = toCanvas(view, at);
  return (
    cardAt(canvas, point) ??
    canvas.nodes.findLast(
      (node) =>
        !isCard(node) &&
        (isNearBorder(node.rect, point, BORDER_DROP / view.zoom) ||
          (node.label !== "" && contains(namePlace(node, detail, view.zoom), point))),
    )
  );
};

/** Whether the canvas point `at` is in one of the groups `ids`. */
export const isInGroup = (canvas: Canvas, ids: readonly string[], at: Point): boolean =>
  ids.some((id) => {
    const node = nodeById(canvas, id);
    return node !== undefined && !isCard(node) && contains(node.rect, at);
  });
