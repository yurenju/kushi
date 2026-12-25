/**
 * What the toolbar and the menus of a canvas (白板) do to what is selected,
 * as edits: connecting two cards, taking an end of an edge elsewhere, making
 * a group of cards, colours and arrows. Nothing here needs a drag.
 */
import type { CanvasEdit } from "./canvas-document.ts";
import {
  type Canvas,
  type CanvasColor,
  type CanvasNode,
  type Edge,
  type EdgeEnd,
  type Group,
} from "./canvas-file.ts";
import { placedAside } from "./adding.ts";
import { facing } from "./edge-path.ts";
import { boundsOf, type Point, rectAround } from "./geometry.ts";
import { edgeById, nodeById } from "./on-canvas.ts";

/** Those of the selected `ids` that are cards and groups, and those that are edges, in the order they were selected. */
export const partsOf = (
  canvas: Canvas,
  ids: readonly string[],
): { readonly nodes: readonly CanvasNode[]; readonly edges: readonly Edge[] } => ({
  nodes: ids.flatMap((id) => nodeById(canvas, id) ?? []),
  edges: ids.flatMap((id) => edgeById(canvas, id) ?? []),
});

/** An edge `id` between the two selected, from the first to the second, on the sides facing each other; undefined for any other number of them. */
export const connection = (
  canvas: Canvas,
  selected: readonly string[],
  id: string,
): Edge | undefined => {
  const { nodes, edges } = partsOf(canvas, selected);
  const [from, to, ...more] = nodes;
  if (from === undefined || to === undefined || more.length + edges.length > 0) return undefined;
  return {
    id,
    from: { node: from.id, side: facing(from.rect, to.rect), arrow: false },
    to: { node: to.id, side: facing(to.rect, from.rect), arrow: true },
    color: undefined,
    label: "",
  };
};

/** Taking the end `end` of the only edge selected to the only card or group selected with it; undefined where that is not what is selected, it is there already, or it is the other end. */
export const reconnection = (
  canvas: Canvas,
  selected: readonly string[],
  end: "from" | "to",
): CanvasEdit | undefined => {
  const { nodes, edges } = partsOf(canvas, selected);
  const [[node], [edge]] = [nodes, edges];
  if (selected.length !== 2 || node === undefined || edge === undefined) return undefined;
  const other = nodeById(canvas, edge[end === "from" ? "to" : "from"].node);
  if (other === undefined || edge.from.node === node.id || edge.to.node === node.id) {
    return undefined;
  }
  const to: EdgeEnd = { ...edge[end], node: node.id, side: facing(node.rect, other.rect) };
  return { type: "changeEdge", id: edge.id, to: { [end]: to } };
};

/** The room a new group leaves around what it is made of, in canvas pixels. */
const GROUP_ROOM = 40;

/** How large a group put on empty canvas is. */
const NEW_GROUP = { width: 600, height: 400 };

const groupOf = (id: string, rect: Group["rect"]): Group => ({
  id,
  kind: "group",
  label: "",
  color: undefined,
  background: undefined,
  rect,
});

/** A group `id` around the cards and groups selected; undefined with fewer than two. */
export const groupAround = (
  canvas: Canvas,
  selected: readonly string[],
  id: string,
): Group | undefined => {
  const { nodes } = partsOf(canvas, selected);
  const bounds = boundsOf(nodes.map(({ rect }) => rect));
  if (nodes.length < 2 || bounds === undefined) return undefined;
  const { x, y, width, height } = bounds;
  return groupOf(id, {
    x: x - GROUP_ROOM,
    y: y - GROUP_ROOM,
    width: width + 2 * GROUP_ROOM,
    height: height + 2 * GROUP_ROOM,
  });
};

/** An empty group `id` with its middle at `middle`. */
export const newGroup = (id: string, middle: Point, { nodes }: Canvas): Group =>
  groupOf(id, placedAside(rectAround(middle, NEW_GROUP), nodes));

/** Makes all that is selected of `color`, undefined for none. */
export const coloring = (
  canvas: Canvas,
  selected: readonly string[],
  color: CanvasColor | undefined,
): readonly CanvasEdit[] => {
  const { nodes, edges } = partsOf(canvas, selected);
  const to = { color: color ?? null };
  return [
    ...nodes.map(({ id }): CanvasEdit => ({ type: "changeNode", id, to })),
    ...edges.map(({ id }): CanvasEdit => ({ type: "changeEdge", id, to })),
  ];
};

/** The colours of what is selected, each once, undefined for none: one alone is the colour of all of it. */
export const colorsOf = (
  canvas: Canvas,
  selected: readonly string[],
): readonly (CanvasColor | undefined)[] => {
  const { nodes, edges } = partsOf(canvas, selected);
  return [...new Set([...nodes, ...edges].map(({ color }) => color))];
};

export type Arrows = "none" | "one" | "both";

/** Which ends of an edge have an arrow; one at either end is `one`. */
const arrowsOf = ({ from, to }: Edge): Arrows =>
  from.arrow && to.arrow ? "both" : from.arrow || to.arrow ? "one" : "none";

/** The arrows of the edges selected, `mixed` where they are not the same; undefined unless only edges are. */
export const arrowsIn = (
  canvas: Canvas,
  selected: readonly string[],
): Arrows | "mixed" | undefined => {
  const { nodes, edges } = partsOf(canvas, selected);
  const [first, ...others] = edges;
  if (first === undefined || nodes.length > 0) return undefined;
  const arrows = arrowsOf(first);
  return others.every((edge) => arrowsOf(edge) === arrows) ? arrows : "mixed";
};

/** Gives the edges selected these arrows. `one` leaves an edge with one at either end as it is, and is at the end of any other. */
export const arrowing = (
  canvas: Canvas,
  selected: readonly string[],
  arrows: Arrows,
): readonly CanvasEdit[] =>
  partsOf(canvas, selected)
    .edges.filter((edge) => arrowsOf(edge) !== arrows)
    .map(({ id, from, to }) => ({
      type: "changeEdge",
      id,
      to: {
        from: { ...from, arrow: arrows === "both" },
        to: { ...to, arrow: arrows !== "none" },
      },
    }));

/** Takes all that is selected off the canvas. */
export const removing = (canvas: Canvas, selected: readonly string[]): readonly CanvasEdit[] => {
  const { nodes, edges } = partsOf(canvas, selected);
  // The edges first: a card takes those at it along.
  return [
    ...edges.map(({ id }): CanvasEdit => ({ type: "removeEdge", id })),
    ...nodes.map(({ id }): CanvasEdit => ({ type: "removeNode", id })),
  ];
};
