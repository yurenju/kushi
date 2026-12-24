/** What is where on a canvas (白板): under a point, or in an area. */
import { type Canvas, type CanvasNode, type Card, type Group, isCard } from "./canvas-file.ts";
import { centerOf, contains, type Point, type Rect, touches } from "./geometry.ts";

/**
 * The card at the canvas point `at`, the one on top when several are.
 * A group is not one: what is empty in it is empty canvas.
 */
export const cardAt = (canvas: Canvas, at: Point): Card | undefined =>
  canvas.nodes.findLast((node): node is Card => isCard(node) && contains(node.rect, at));

/** Finds the group (群組) what is at `rect` lies in: the one its middle is in, the one on top when several are. */
export const groupFinder = (canvas: Canvas): ((rect: Rect) => Group | undefined) => {
  const groups = canvas.nodes.filter((node) => !isCard(node));
  return (rect) => {
    const middle = centerOf(rect);
    return groups.findLast((group) => contains(group.rect, middle));
  };
};

/** The nodes in the area `area` of the canvas, even partly, in their order. */
export const nodesIn = (canvas: Canvas, area: Rect): readonly CanvasNode[] =>
  canvas.nodes.filter(({ rect }) => touches(rect, area));

/**
 * What to draw: the nodes in `area`, and those with an id in `keep`
 * wherever they are, in their order. A card with the focus is kept, and so is a selected one, which
 * may be scrolled: gone from the screen, both would be lost.
 */
export const nodesShown = (
  canvas: Canvas,
  area: Rect,
  keep: readonly string[],
): readonly CanvasNode[] =>
  canvas.nodes.filter(({ id, rect }) => touches(rect, area) || keep.includes(id));

/**
 * Where the keyboard goes from `from`, a step on or back in the order of
 * the nodes, those out of sight too; from none, to the first one in `area`,
 * or the first of all when it is empty. Undefined at either end: out of the
 * canvas.
 */
export const nextNode = (
  canvas: Canvas,
  area: Rect,
  from: string | undefined,
  step: 1 | -1,
): CanvasNode | undefined => {
  if (from === undefined) {
    if (step === -1) return undefined;
    return canvas.nodes.find(({ rect }) => touches(rect, area)) ?? canvas.nodes[0];
  }
  const at = canvas.nodes.findIndex(({ id }) => id === from);
  return at === -1 ? undefined : canvas.nodes[at + step];
};

/** The nodes of each canvas by their ids, for one of thousands is looked for at every step. */
const byId = new WeakMap<Canvas, ReadonlyMap<string, CanvasNode>>();

export const nodeById = (canvas: Canvas, id: string): CanvasNode | undefined => {
  const nodes = byId.get(canvas) ?? new Map(canvas.nodes.map((node) => [node.id, node]));
  byId.set(canvas, nodes);
  return nodes.get(id);
};

/** What of `canvas` is the card `id`; undefined for a group too. */
export const cardById = (canvas: Canvas, id: string): Card | undefined => {
  const node = nodeById(canvas, id);
  return node !== undefined && isCard(node) ? node : undefined;
};
