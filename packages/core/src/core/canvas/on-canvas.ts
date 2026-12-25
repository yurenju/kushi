/** What is where on a canvas (白板): under a point, or in an area. */
import {
  type Canvas,
  type CanvasNode,
  type Card,
  type Edge,
  type Group,
  isCard,
} from "./canvas-file.ts";
import { type EdgePath, edgePath } from "./edge-path.ts";
import { centerOf, contains, holds, type Point, type Rect, touches } from "./geometry.ts";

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

/** The edges of each canvas by their ids, each with where it runs. */
const pathsOf = new WeakMap<Canvas, ReadonlyMap<string, PlacedEdge>>();

/** An edge (連線) and the line it runs along. */
export type PlacedEdge = { readonly edge: Edge; readonly path: EdgePath };

/**
 * The edges of `canvas` with where they run, by their ids. One that has the
 * id of a card or a group too is left out: what is selected is known by its
 * id alone, and removing the line would remove the card.
 */
export const placedEdges = (canvas: Canvas): ReadonlyMap<string, PlacedEdge> => {
  const there = pathsOf.get(canvas);
  if (there !== undefined) return there;
  const placed = new Map(
    canvas.edges.flatMap((edge) => {
      const from = nodeById(canvas, edge.from.node);
      const to = nodeById(canvas, edge.to.node);
      return from === undefined || to === undefined || nodeById(canvas, edge.id) !== undefined
        ? []
        : [[edge.id, { edge, path: edgePath(edge, from.rect, to.rect) }] as const];
    }),
  );
  pathsOf.set(canvas, placed);
  return placed;
};

/** The edge `id` of `canvas`, one that can be selected (`placedEdges`). */
export const edgeById = (canvas: Canvas, id: string): Edge | undefined =>
  placedEdges(canvas).get(id)?.edge;

/** Whether a card, a group or an edge that can be selected has the id `id`. */
export const isOnCanvas = (canvas: Canvas, id: string): boolean =>
  nodeById(canvas, id) !== undefined || edgeById(canvas, id) !== undefined;

/** The edges at the card or the group `node`, in their order. */
export const edgesAt = (canvas: Canvas, node: string): readonly Edge[] =>
  [...placedEdges(canvas).values()]
    .map(({ edge }) => edge)
    .filter(({ from, to }) => from.node === node || to.node === node);

/**
 * The cards and groups of `ids`, and all that lies wholly in one of those
 * that are groups: what moves when they do, each once, in the canvas's order.
 */
export const withContents = (canvas: Canvas, ids: readonly string[]): readonly string[] => {
  const chosen = new Set(ids);
  const groups = canvas.nodes.filter((node) => !isCard(node) && chosen.has(node.id));
  return canvas.nodes.flatMap(({ id, rect }) =>
    chosen.has(id) || groups.some((group) => holds(group.rect, rect)) ? [id] : [],
  );
};
