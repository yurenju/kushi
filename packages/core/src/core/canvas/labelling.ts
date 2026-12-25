/**
 * Writing the text of an edge (連線) or the name of a group (群組) in its
 * place on a canvas (白板). As with a text card (`writing.ts`), what is
 * typed is on the canvas at once, so nothing is lost however it ends, and
 * all of it is one step to undo.
 */
import type { CanvasEdit } from "./canvas-document.ts";
import { type Canvas, isCard } from "./canvas-file.ts";
import { edgeById, nodeById } from "./on-canvas.ts";

export type Labelling = {
  /** The edge or the group. */
  readonly id: string;
  /** Whether it is a group just added: naming it is part of the step that did. */
  readonly isNew: boolean;
  /** What it was before, or as a change made elsewhere left it since. */
  readonly before: string;
  /** All there is in the box now. */
  readonly text: string;
};

/** The text of the edge `id`, or the name of the group; undefined for what has neither. */
export const labelOf = (canvas: Canvas, id: string): string | undefined => {
  const node = nodeById(canvas, id);
  if (node !== undefined) return isCard(node) ? undefined : node.label;
  return edgeById(canvas, id)?.label;
};

/** The label `text` in the box makes: nothing but white space is none. */
export const labelIn = (text: string): string => (text.trim() === "" ? "" : text);

/** What makes `text` the text of the edge or the group `id`. */
export const labelEdit = (canvas: Canvas, id: string, text: string): CanvasEdit => {
  const to = { label: labelIn(text) };
  return nodeById(canvas, id) === undefined
    ? { type: "changeEdge", id, to }
    : { type: "changeNode", id, to };
};

/** What the changes made by writing the label of `id` are known by, to be one step; adding a group that is named at once is part of it. */
export const labellingStep = (id: string): string => `label ${id}`;
