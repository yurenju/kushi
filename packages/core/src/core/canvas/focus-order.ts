/** Where the Tab key goes on a canvas (白板): over all that lies on it, though only what is near is drawn. */
import type { Canvas } from "./canvas-file.ts";
import { type Rect, touches } from "./geometry.ts";
import { edgeById, edgesAt } from "./on-canvas.ts";

/**
 * The id Tab goes to from `from`, a `step` on or back. The cards and groups
 * come in the file's order, those out of sight too; from none, first the
 * first one in `area`, or the first of all when it is empty. Edges (連線)
 * are no part of that, or a canvas of many would have no end: from one, Tab
 * goes over the others of the same card, and then on from that card, or back
 * to it. `edgesOf` is the card or the group whose edges were asked for
 * (選取連線), as an edge has two. Undefined at either end: out of the canvas.
 */
export const nextOnTab = (
  canvas: Canvas,
  area: Rect,
  from: string | undefined,
  edgesOf: string | undefined,
  step: 1 | -1,
): string | undefined => {
  if (from === undefined) {
    if (step === -1) return undefined;
    return (canvas.nodes.find(({ rect }) => touches(rect, area)) ?? canvas.nodes[0])?.id;
  }
  const edge = edgeById(canvas, from);
  if (edge === undefined) return nodeBeside(canvas, from, step);
  const node = edge.to.node === edgesOf ? edge.to.node : edge.from.node;
  const edges = edgesAt(canvas, node);
  const next = edges[edges.indexOf(edge) + step];
  if (next !== undefined) return next.id;
  return step === -1 ? node : nodeBeside(canvas, node, step);
};

const nodeBeside = (canvas: Canvas, id: string, step: 1 | -1): string | undefined => {
  const at = canvas.nodes.findIndex((node) => node.id === id);
  return at === -1 ? undefined : canvas.nodes[at + step]?.id;
};
