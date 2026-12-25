/**
 * What a drag does to a canvas (白板): moving what is selected, resizing it,
 * selecting an area, or adding a file from the sidebar. Each is settled at the press, and shown as a preview
 * of where things would come to; what a drag comes to follows from its press
 * and where the pointer is now, and from nothing in between.
 */
import { unreachable } from "../../lib/result/index.ts";
import type { CanvasEdit } from "./canvas-document.ts";
import { type Canvas, type FileCard, isCard } from "./canvas-file.ts";
import { holds, type Point, type Rect, rectAround, type Size, touches } from "./geometry.ts";
import { cardAt, nodeById } from "./on-canvas.ts";
import { rectToScreen, toCanvas, type View } from "./viewport.ts";

/** The side or the corner something is resized by, as the compass and CSS name it. */
export type Grip = "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "nw";

/** What a drag from a press does, once it is one. */
export type Drag =
  /** Moves these, whichever they are: no more join on the way. */
  | { readonly kind: "moving"; readonly ids: readonly string[] }
  | { readonly kind: "resizing"; readonly id: string; readonly grip: Grip }
  /** Selects what is in the area dragged over, besides what was. */
  | { readonly kind: "selecting" }
  /**
   * Adds `card`, whose id is the only one of `ids`, with its middle where it
   * is let go. The press was not on the canvas but in a list beside it, at
   * the screen point `from`.
   */
  | {
      readonly kind: "adding";
      readonly ids: readonly string[];
      readonly card: FileCard;
      readonly from: Point;
    };

/** The kinds of gesture that may change the canvas, or what is selected. */
export type DragKind = Drag["kind"];

/** A box to tick (勾選框) in the text of a card, by its line. */
export type Box = { readonly card: string; readonly line: number };

/** A press a drag may come of. */
export type DragPress = {
  readonly drag: Drag;
  /** The canvas point pressed, which the view moving under the pointer does not change. */
  readonly start: Point;
  /** What was selected before, to go back to. */
  readonly before: readonly string[];
  /** The card a click there selects. */
  readonly card: string | undefined;
  /** Whether Shift was held: a click adds to what is selected. */
  readonly adding: boolean;
  /** The box of a text card pressed, which a click ticks in place of selecting. */
  readonly box?: Box | undefined;
};

/** What letting go now would come to. */
export type DragPreview = {
  /** The cards and groups dragged, or the one to be added. */
  readonly ids: readonly string[];
  /** Where each of them would be, on the canvas. */
  readonly rects: readonly { readonly id: string; readonly rect: Rect }[];
  /** The card to be added, where it would be: on no canvas yet. */
  readonly adds?: FileCard;
  /** The area being selected, on the canvas. */
  readonly area: Rect | undefined;
  /** The card or the group it would be let go on, for a drag that goes to one; undefined for the canvas itself. */
  readonly target: string | undefined;
  /** Whether it would do anything: let go outside the canvas, it is called off. */
  readonly accepted: boolean;
};

/** The smallest something can be made, in canvas pixels: one line of text, and a few letters across. */
export const SMALLEST: Size = { width: 80, height: 60 };

/** How far out of a border, and into it, it can be taken hold of, in pixels on the screen. */
const GRIP_OUT = 8;
const GRIP_IN = 5;
/** How far along a border from a corner it is the corner that is held. */
const GRIP_CORNER = 14;
/** What is smaller on the screen has no borders to hold, or there would be no middle left to move it by. */
const GRIP_LEAST = 32;

/** The side of `length` that `at`, counted from its start, holds: -1 the start, 1 the end. */
const heldEnd = (at: number, length: number, reach: number): -1 | 0 | 1 =>
  at < reach ? -1 : at > length - reach ? 1 : 0;

const GRIPS = [
  ["nw", "n", "ne"],
  ["w", undefined, "e"],
  ["sw", "s", "se"],
] as const satisfies readonly (readonly (Grip | undefined)[])[];

/** By which border, if by one, the only thing selected is held at the screen point `at`. */
export const gripAt = (
  canvas: Canvas,
  view: View,
  selected: readonly string[],
  at: Point,
): { readonly id: string; readonly grip: Grip } | undefined => {
  const [id, ...others] = selected;
  const node = id === undefined || others.length > 0 ? undefined : nodeById(canvas, id);
  if (node === undefined) return undefined;
  const { x, y, width, height } = rectToScreen(view, node.rect);
  if (Math.min(width, height) < GRIP_LEAST) return undefined;
  const [dx, dy] = [at.x - x, at.y - y];
  const inReach = (d: number, length: number) => d >= -GRIP_OUT && d <= length + GRIP_OUT;
  if (!inReach(dx, width) || !inReach(dy, height)) return undefined;
  const [sideX, sideY] = [heldEnd(dx, width, GRIP_IN), heldEnd(dy, height, GRIP_IN)];
  if (sideX === 0 && sideY === 0) return undefined;
  // What lies over it is what is pressed.
  const over = cardAt(canvas, toCanvas(view, at));
  if (over !== undefined && over.id !== node.id) return undefined;
  const column = sideX === 0 ? heldEnd(dx, width, GRIP_CORNER) : sideX;
  const row = sideY === 0 ? heldEnd(dy, height, GRIP_CORNER) : sideY;
  const grip = GRIPS[row + 1]?.[column + 1];
  return grip === undefined ? undefined : { id: node.id, grip };
};

/** The start and the length of a side whose end `held` moved by `by`, no shorter than `least`. */
const stretched = (
  start: number,
  length: number,
  held: -1 | 0 | 1,
  by: number,
  least: number,
): readonly [number, number] => {
  if (held === 0) return [start, length];
  // One already smaller stays as small as it is.
  const smallest = Math.min(least, length);
  const now = Math.max(smallest, Math.round(length + held * by));
  return held === 1 ? [start, now] : [start + length - now, now];
};

const endHeld = (grip: Grip, start: string, end: string): -1 | 0 | 1 =>
  grip.includes(start) ? -1 : grip.includes(end) ? 1 : 0;

/** `rect` with its border `grip` moved by `by`: the other side stays where it is. */
export const resized = (rect: Rect, grip: Grip, by: Point): Rect => {
  const [x, width] = stretched(rect.x, rect.width, endHeld(grip, "w", "e"), by.x, SMALLEST.width);
  const [y, height] = stretched(
    rect.y,
    rect.height,
    endHeld(grip, "n", "s"),
    by.y,
    SMALLEST.height,
  );
  return { x, y, width, height };
};

/** `rect` moved by `by`, to whole pixels. */
export const movedBy = (rect: Rect, by: Point): Rect => ({
  ...rect,
  x: Math.round(rect.x + by.x),
  y: Math.round(rect.y + by.y),
});

const areaBetween = (a: Point, b: Point): Rect => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  width: Math.abs(a.x - b.x),
  height: Math.abs(a.y - b.y),
});

/** What is selected during a drag: what is moved or resized, or what the area takes in with what was before. */
export const selectedBy = (
  canvas: Canvas,
  { drag, start, before }: DragPress,
  now: Point,
): readonly string[] => {
  switch (drag.kind) {
    case "moving":
      return drag.ids;
    case "resizing":
    case "adding":
      return before;
    case "selecting": {
      const area = areaBetween(start, now);
      const kept = new Set(before);
      return canvas.nodes.flatMap((node) => {
        // A group is around much of the canvas: only one taken in whole is meant.
        const taken = isCard(node) ? touches(node.rect, area) : holds(area, node.rect);
        return taken || kept.has(node.id) ? [node.id] : [];
      });
    }
    default:
      return unreachable(drag);
  }
};

/** What a drag from `press` comes to with the pointer at the canvas point `now`, where it would be `accepted` or not. */
export const previewOf = (
  canvas: Canvas,
  { drag, start }: DragPress,
  now: Point,
  accepted: boolean,
): DragPreview => {
  const by = { x: now.x - start.x, y: now.y - start.y };
  const none = { target: undefined, accepted };
  switch (drag.kind) {
    case "moving": {
      const rects = drag.ids.flatMap((id) => {
        const node = nodeById(canvas, id);
        return node === undefined ? [] : [{ id, rect: movedBy(node.rect, by) }];
      });
      return { ...none, ids: drag.ids, rects, area: undefined };
    }
    case "resizing": {
      const node = nodeById(canvas, drag.id);
      const rects =
        node === undefined ? [] : [{ id: drag.id, rect: resized(node.rect, drag.grip, by) }];
      return { ...none, ids: [drag.id], rects, area: undefined };
    }
    case "selecting":
      return { ...none, ids: [], rects: [], area: areaBetween(start, now) };
    case "adding": {
      const adds = { ...drag.card, rect: rectAround(now, drag.card.rect) };
      const rects = [{ id: adds.id, rect: adds.rect }];
      return { ...none, ids: drag.ids, rects, adds, area: undefined };
    }
    default:
      return unreachable(drag);
  }
};

/** `canvas` as it is drawn during a drag: with what is dragged where it would come to, all else the same objects; without what is to be added, which is on it only once let go. */
export const canvasWith = (canvas: Canvas, { rects, adds }: DragPreview): Canvas => {
  if (rects.length === 0 || adds !== undefined) return canvas;
  const places = new Map(rects.map(({ id, rect }) => [id, rect]));
  return {
    ...canvas,
    nodes: canvas.nodes.map((node) => {
      const rect = places.get(node.id);
      return rect === undefined ? node : { ...node, rect };
    }),
  };
};

/** The edits that make a preview so. */
export const editsOf = ({ rects, adds }: DragPreview): readonly CanvasEdit[] =>
  adds === undefined
    ? rects.map(({ id, rect }) => ({ type: "changeNode", id, to: { rect } }))
    : [{ type: "addNode", node: adds }];
