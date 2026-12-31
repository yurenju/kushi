/**
 * What writing in a text card (文字卡片), the text of an edge (連線) or the
 * name of a group (群組) does to the state of a canvas (白板): one of them
 * at a time, all of it one step to undo, or none where it comes to nothing.
 */
import type { CanvasEdit, CanvasMove } from "./canvas-document.ts";
import type { Canvas, Edge, TextCard } from "./canvas-file.ts";
import { stepEnded, takenBack } from "./editing.ts";
import type { Rect } from "./geometry.ts";
import { type Labelling, labelEdit, labelIn, labellingStep, labelOf } from "./labelling.ts";
import { cardById, nodeById, placedEdges } from "./on-canvas.ts";
import { namePlace } from "./pointing.ts";
import { withTextEdited } from "./raw-json.ts";
import { centeredOn, revealing } from "./viewport.ts";
import { type Writing, writingStep } from "./writing.ts";
import {
  canAdd,
  cancelled,
  type CanvasState,
  canWrite,
  isWriting,
  onWay,
  READING_ZOOM,
  REVEAL_MARGIN,
  revealed,
  stillSelected,
  viewOf,
  withEditing,
  withEdits,
  withView,
} from "./canvas-state.ts";

/** `card` is the one written in from here on, selected; from far out the view goes to where it can be read. */
const writingIn = (
  before: CanvasState,
  card: TextCard,
  { isNew, edge }: Pick<Writing, "isNew" | "edge">,
  time: number,
): CanvasState => {
  const state: CanvasState = {
    ...cancelled(finished(before)),
    selected: [card.id],
    writing: { card, isNew, edge, text: card.text },
    editing: before.editing && stepEnded(before.editing),
  };
  return state.detail === "content"
    ? state
    : onWay(state, (from) => viewOf(card, state.size, from), time);
};

export const writes = (state: CanvasState, id: string, time: number): CanvasState => {
  const card = cardById(state.canvas, id);
  if (card?.kind !== "text" || !canWrite(state)) return state;
  return writingIn(state, card, { isNew: false }, time);
};

/** `card`, a new one, is written in, joined by `edge` if it has one. */
export const addsText = (
  state: CanvasState,
  card: TextCard,
  edge: Edge | undefined,
  time: number,
): CanvasState => {
  if (!canAdd(state) || nodeById(state.canvas, card.id) !== undefined) return state;
  const writing = writingIn(state, card, { isNew: true, edge }, time);
  return writing.flight === undefined
    ? withView(writing, revealing(state.view, state.size, card.rect, REVEAL_MARGIN))
    : writing;
};

/** What was written, known as `step`, is taken back, as it is now what it was before: nothing is left to undo. Undefined when it cannot be. */
const unwritten = (state: CanvasState, step: string): CanvasState | undefined => {
  const back = state.editing && takenBack(state.editing, step);
  return back && withEditing(state, back);
};

const isBlank = (text: string): boolean => text.trim() === "";

/** The card being written in has `text`: a new one is on the canvas while it has any. */
export const typed = (before: CanvasState, text: string): CanvasState => {
  const { writing } = before;
  if (writing === undefined || writing.text === text) return before;
  const state = { ...before, writing: { ...writing, text } };
  const { card, isNew, edge } = writing;
  const isThere = nodeById(state.canvas, card.id) !== undefined;
  if (isNew && isBlank(text)) {
    if (!isThere) return state;
    // Changed elsewhere meanwhile, there is no taking it back: it is removed, as a step.
    return (
      unwritten(state, writingStep(card)) ?? withEdits(state, [{ type: "removeNode", id: card.id }])
    );
  }
  const joins = edge !== undefined && nodeById(state.canvas, edge.from.node) !== undefined;
  const edits: readonly CanvasEdit[] = isThere
    ? [{ type: "changeNode", id: card.id, to: { text } }]
    : [
        { type: "addNode", node: { ...card, text } },
        ...(joins ? [{ type: "addEdge", edge } as const] : []),
      ];
  // However long it takes, it is one step.
  return withEdits(state, edits, { of: writingStep(card), time: 0 });
};

/** The text of the edge or the group `id` is written from here on, selected, in sight and large enough to be read. */
export const labels = (before: CanvasState, id: string, time: number): CanvasState => {
  if (before.labelling?.id === id || !canAdd(before)) return before;
  const done = cancelled(finished(before));
  const text = labelOf(done.canvas, id);
  if (text === undefined) return before;
  // One just added is named in the step that added it.
  const isNew = before.editing?.going?.of === labellingStep(id);
  const state: CanvasState = {
    ...done,
    selected: [id],
    labelling: { id, isNew, before: text, text },
    editing: isNew ? before.editing : done.editing && stepEnded(done.editing),
  };
  const { canvas, view, size, detail } = state;
  const node = nodeById(canvas, id);
  if (node?.kind === "group") return revealed(state, namePlace(node, detail, view.zoom));
  const middle = middleOfEdge(canvas, id);
  if (middle === undefined) return state;
  return detail === "content"
    ? revealed(state, middle)
    : onWay(state, () => centeredOn(middle, size, READING_ZOOM), time);
};

/** The point in the middle of the edge `id`, where its text goes, as an area. */
export const middleOfEdge = (canvas: Canvas, id: string): Rect | undefined => {
  const middle = placedEdges(canvas).get(id)?.path.middle;
  return middle && { ...middle, width: 0, height: 0 };
};

/** The edge or the group whose text is written has `text`. */
export const labelled = (state: CanvasState, text: string): CanvasState => {
  const { labelling, canvas } = state;
  if (labelling === undefined || labelling.text === text) return state;
  const next = { ...state, labelling: { ...labelling, text } };
  const { id } = labelling;
  return withEdits(next, [labelEdit(canvas, id, text)], { of: labellingStep(id), time: 0 });
};

/** Nothing more is written, in a card or as a label: what was is one step, or none where it came to nothing. Nor is it asked any more what a new edge goes to. */
export const finished = (before: CanvasState): CanvasState => {
  const state = before.extending === undefined ? before : { ...before, extending: undefined };
  const { writing, labelling } = state;
  if (!isWriting(state)) return state;
  const isAsBefore =
    writing === undefined
      ? labelling?.isNew === false && labelIn(labelling.text) === labelling.before
      : !writing.isNew && writing.text === writing.card.text;
  const step =
    writing === undefined ? labellingStep(labelling?.id ?? "") : writingStep(writing.card);
  const kept = (isAsBefore ? unwritten(state, step) : undefined) ?? state;
  const done = { ...kept, writing: undefined, labelling: undefined };
  return {
    ...done,
    editing: done.editing && stepEnded(done.editing),
    selected: stillSelected(done, done.canvas),
  };
};

/** What is written in once the canvas is `canvas`, by a change made elsewhere; `goesOn`, when nothing of the card changed. */
export const writingAfter = (
  { writing, canvas: before }: CanvasState,
  canvas: Canvas,
): { readonly writing: Writing | undefined; readonly goesOn: boolean } => {
  if (writing === undefined) return { writing, goesOn: false };
  const { id } = writing.card;
  const now = cardById(canvas, id);
  if (now === undefined && nodeById(before, id) === undefined) return { writing, goesOn: true };
  if (now?.kind !== "text") return { writing: undefined, goesOn: false };
  if (now.text !== writing.text) {
    return { writing: { card: now, isNew: false, text: now.text }, goesOn: false };
  }
  // Where it is now, should it be emptied and written in again.
  const { text } = writing.card;
  return { writing: { ...writing, card: { ...now, text } }, goesOn: true };
};

/** The links of the card being written in point to the files that moved where they are now. */
export const writingAfterMove = (state: CanvasState, { linksIn }: CanvasMove): CanvasState => {
  const { writing } = state;
  if (writing === undefined) return state;
  const moved = (text: string) => withTextEdited(text, linksIn(text));
  const { card, text } = writing;
  return {
    ...state,
    writing: { ...writing, card: { ...card, text: moved(card.text) }, text: moved(text) },
  };
};

/** The edge or the group whose text is written once the canvas is `canvas`, by a change made elsewhere; `goesOn`, when nothing of the text changed. */
export const labellingAfter = (
  { labelling }: CanvasState,
  canvas: Canvas,
): { readonly labelling: Labelling | undefined; readonly goesOn: boolean } => {
  const now = labelling && labelOf(canvas, labelling.id);
  if (labelling === undefined || now === undefined) return { labelling: undefined, goesOn: false };
  return now === labelIn(labelling.text)
    ? { labelling, goesOn: true }
    : { labelling: { ...labelling, isNew: false, before: now, text: now }, goesOn: false };
};
