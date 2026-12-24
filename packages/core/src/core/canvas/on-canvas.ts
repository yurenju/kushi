/** What is where on a canvas (白板): under a point, or in an area. */
import { type Canvas, type CanvasNode, type Card, isCard } from "./canvas-file.ts";
import { contains, type Point, type Rect, touches } from "./geometry.ts";

/**
 * The card at the canvas point `at`, the one on top when several are.
 * A group is not one: what is empty in it is empty canvas.
 */
export const cardAt = (canvas: Canvas, at: Point): Card | undefined =>
  canvas.nodes.findLast((node): node is Card => isCard(node) && contains(node.rect, at));

/** The nodes in the area `area` of the canvas, even partly, in their order. */
export const nodesIn = (canvas: Canvas, area: Rect): readonly CanvasNode[] =>
  canvas.nodes.filter(({ rect }) => touches(rect, area));

export const nodeById = (canvas: Canvas, id: string): CanvasNode | undefined =>
  canvas.nodes.find((node) => node.id === id);

/** What of `canvas` is the card `id`; undefined for a group too. */
export const cardById = (canvas: Canvas, id: string): Card | undefined => {
  const node = nodeById(canvas, id);
  return node !== undefined && isCard(node) ? node : undefined;
};
