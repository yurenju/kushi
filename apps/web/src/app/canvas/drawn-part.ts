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
 * is in sight, and wherever they are the selected cards, which may be
 * scrolled, and `focused`, which would lose the focus. As blocks, cards are
 * drawn together, and only the kept ones for themselves too.
 */
export const nodesDrawn = (
  state: CanvasState,
  focused: string | undefined,
): readonly CanvasNode[] => {
  const { canvas, view, size, detail } = state;
  const kept = focused === undefined ? state.selected : [...state.selected, focused];
  const nodes = nodesShown(canvas, shownArea(view, size, DRAWN_MARGIN), kept);
  return detail === "blocks"
    ? nodes.filter((node) => !isCard(node) || kept.includes(node.id))
    : nodes;
};

export type DrawnPart = {
  readonly nodes: readonly CanvasNode[];
  readonly edges: readonly DrawnEdge[];
};

const same = <T>(a: readonly T[], b: readonly T[]): boolean =>
  a.length === b.length && a.every((each, index) => each === b[index]);

/** Finds the part drawn at each step, the same lists for as long as the same is on them, so that a step that brings nothing draws nothing. */
export const createDrawnPart = (): ((
  state: CanvasState,
  focused: string | undefined,
) => DrawnPart) => {
  let of: { readonly canvas: Canvas; readonly edges: readonly DrawnEdge[] } | undefined;
  let last: DrawnPart = { nodes: [], edges: [] };
  return (state, focused) => {
    const { canvas, view, size } = state;
    if (of?.canvas !== canvas) of = { canvas, edges: drawnEdges(canvas) };
    const area = shownArea(view, size, DRAWN_MARGIN);
    const nodes = nodesDrawn(state, focused);
    const edges = of.edges.filter(({ path }) => touches(path.bounds, area));
    last = {
      nodes: same(last.nodes, nodes) ? last.nodes : nodes,
      edges: same(last.edges, edges) ? last.edges : edges,
    };
    return last;
  };
};
