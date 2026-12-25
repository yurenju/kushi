/** What part of a canvas (白板) is drawn: what is in sight, and a little around it. */
import {
  type Canvas,
  type CanvasNode,
  type CanvasState,
  isCard,
  nodesShown,
  shownArea,
  touches,
} from "@kushi/core/core/canvas/index.ts";
import { type DrawnEdge, drawnEdges } from "./canvas-edges.tsx";

/** How far around what is in sight, in pixels on the screen: a step of a move finds what it brings there already. */
export const DRAWN_MARGIN = 150;

/**
 * The cards and groups drawn in `state`, from the bottom up: those near what
 * is in sight, and wherever they are the only card selected, which may be
 * scrolled, and `focused`, which would lose the focus. As blocks, cards are
 * drawn together, and only the kept ones for themselves too.
 */
export const nodesDrawn = (
  state: CanvasState,
  focused: string | undefined,
): readonly CanvasNode[] => {
  const { shown, selected, view, size, detail } = state;
  // Of many selected none scrolls, and there may be a thousand.
  const alone = selected.length === 1 ? selected : [];
  const kept = focused === undefined ? alone : [...alone, focused];
  const nodes = nodesShown(shown, shownArea(view, size, DRAWN_MARGIN), kept);
  if (detail !== "blocks") return nodes;
  const framed = new Set(focused === undefined ? selected : [...selected, focused]);
  return nodes.filter((node) => !isCard(node) || framed.has(node.id));
};

export type DrawnPart = {
  readonly nodes: readonly CanvasNode[];
  readonly edges: readonly DrawnEdge[];
};

const same = <T>(a: readonly T[], b: readonly T[]): boolean =>
  a.length === b.length && a.every((each, index) => each === b[index]);

/** Those of `edges` near what is in sight in `state`, by their line or by their text. */
export const edgesNear = (
  edges: readonly DrawnEdge[],
  { view, size }: CanvasState,
  focused: string | undefined,
): readonly DrawnEdge[] => {
  const area = shownArea(view, size, DRAWN_MARGIN);
  return edges.filter(
    ({ edge, path, label }) =>
      touches(path.bounds, area) ||
      (label !== undefined && touches(label, area)) ||
      edge.id === focused,
  );
};

/** Finds the part drawn at each step, the same object for as long as the same is on it, so that a step that brings nothing draws nothing. */
export const createDrawnPart = (): ((
  state: CanvasState,
  focused: string | undefined,
) => DrawnPart) => {
  let of: { readonly canvas: Canvas; readonly edges: readonly DrawnEdge[] } | undefined;
  let last: DrawnPart = { nodes: [], edges: [] };
  return (state, focused) => {
    const { shown: canvas } = state;
    if (of?.canvas !== canvas) of = { canvas, edges: drawnEdges(canvas, of) };
    const found = { nodes: nodesDrawn(state, focused), edges: edgesNear(of.edges, state, focused) };
    const nodes = same(last.nodes, found.nodes) ? last.nodes : found.nodes;
    const edges = same(last.edges, found.edges) ? last.edges : found.edges;
    if (nodes !== last.nodes || edges !== last.edges) last = { nodes, edges };
    return last;
  };
};
