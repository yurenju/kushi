/**
 * A canvas (白板) being edited: its file (`canvas-document.ts`) with what can
 * be undone and done again. Changes made elsewhere come in without a step of
 * their own, and undoing never writes over them.
 */
import { err, ok, type Result } from "../../lib/result/index.ts";
import {
  type CanvasDocument,
  type CanvasEdit,
  type CanvasMove,
  type CanvasUndo,
  documentAfterMove,
  editDocument,
  filesPutBack,
  type EditDoesNotFit,
  joinedUndo,
  undoAfterMove,
  undoEdit,
} from "./canvas-document.ts";

/** How many steps can be undone. */
const MOST_STEPS = 200;

/** How soon after a change another of its kind is one step with it, in milliseconds. */
export const SAME_STEP_MS = 1000;

/** A change that goes on: changes with the same `of`, each soon after the last, are undone together. */
export type Repeated = {
  readonly of: string;
  readonly time: number;
  /** What the first of them was about, for those after it to be about the same. */
  readonly ids?: readonly string[];
};

export type CanvasEditing = {
  readonly document: CanvasDocument;
  /** The steps to undo, the last done at the end. */
  readonly undos: readonly CanvasUndo[];
  /** The steps to do again, the last undone at the end. */
  readonly redos: readonly CanvasUndo[];
  /** The last change, when the next may go on with it. */
  readonly going: Repeated | undefined;
};

export const startEditing = (document: CanvasDocument): CanvasEditing => ({
  document,
  undos: [],
  redos: [],
  going: undefined,
});

/** Makes `edits` as one step, or as part of the last one when `repeated` goes on with it. The same when they change nothing. */
export const edited = (
  editing: CanvasEditing,
  edits: readonly CanvasEdit[],
  repeated?: Repeated,
): Result<CanvasEditing, EditDoesNotFit> => {
  const done = editDocument(editing.document, edits);
  if (done._tag === "Err") return done;
  const { document, undo } = done.value;
  if (document === editing.document) return ok(editing);
  const { undos, going } = editing;
  const last = undos.at(-1);
  const goesOn =
    repeated !== undefined &&
    going?.of === repeated.of &&
    repeated.time - going.time <= SAME_STEP_MS;
  return ok({
    document,
    undos:
      goesOn && last !== undefined
        ? [...undos.slice(0, -1), joinedUndo(last, undo)]
        : [...undos, undo].slice(-MOST_STEPS),
    redos: [],
    going: repeated,
  });
};

/** Undoes the last step, or does the last undone again; an error when a change made elsewhere since is in the way. */
export const stepped = (
  editing: CanvasEditing,
  way: "undo" | "redo",
): Result<CanvasEditing, EditDoesNotFit> => {
  const [from, to] = way === "undo" ? (["undos", "redos"] as const) : (["redos", "undos"] as const);
  const step = editing[from].at(-1);
  if (step === undefined) return ok(editing);
  const done = undoEdit(editing.document, step);
  if (done._tag === "Err") return err(done.error);
  return ok({
    ...editing,
    document: done.value.document,
    [from]: editing[from].slice(0, -1),
    [to]: [...editing[to], done.value.undo],
    going: undefined,
  });
};

/**
 * As if the changes known as `of` had not been made: the last step, taken
 * back with nothing to do again. Undefined when that is not the last step,
 * or a change made elsewhere since is in the way.
 */
export const takenBack = (editing: CanvasEditing, of: string): CanvasEditing | undefined => {
  if (editing.going?.of !== of) return undefined;
  const back = stepped(editing, "undo");
  return back._tag === "Ok" ? { ...back.value, redos: [] } : undefined;
};

/** The next change is a step of its own. */
export const stepEnded = (editing: CanvasEditing): CanvasEditing =>
  editing.going === undefined ? editing : { ...editing, going: undefined };

/** With nothing left to undo. */
export const forgetting = ({ document }: CanvasEditing): CanvasEditing => startEditing(document);

/** The file is `document` now, by a change made elsewhere: no step, and what was done here can still be undone where it is as it was left. `goesOn`: whether the last change may go on after it, as nothing of it changed. */
export const changedElsewhere = (
  editing: CanvasEditing,
  document: CanvasDocument,
  goesOn = false,
): CanvasEditing => ({
  ...editing,
  document,
  going: goesOn ? editing.going : undefined,
});

/**
 * The files the canvas names, or links to, moved: it names them where they
 * are, and so does what is undone. With `stepsOnly`, only what is undone, as
 * the canvas was read with them there. `goesOn` as in `changedElsewhere`.
 */
export const filesMovedIn = (
  editing: CanvasEditing,
  move: CanvasMove,
  { goesOn = false, stepsOnly = false } = {},
): CanvasEditing => {
  const document = stepsOnly ? editing.document : documentAfterMove(editing.document, move);
  const undos = editing.undos.map((undo) => undoAfterMove(undo, move));
  const redos = editing.redos.map((undo) => undoAfterMove(undo, move));
  const isSame =
    document === editing.document &&
    undos.every((undo, index) => undo === editing.undos[index]) &&
    redos.every((undo, index) => undo === editing.redos[index]);
  return isSame ? editing : { document, undos, redos, going: goesOn ? editing.going : undefined };
};

/**
 * The files `isGone` tells of are not where the steps have them, and nobody
 * knows where they went: a step that would put one back on the canvas, by a
 * path that may be stale, can no longer be undone or done again, nor can
 * those that come after it.
 */
export const filesGoneFrom = (
  editing: CanvasEditing,
  isGone: (file: string) => boolean,
): CanvasEditing => {
  const left = (steps: readonly CanvasUndo[]) => {
    const last = steps.findLastIndex((step) => filesPutBack(step).some(isGone));
    return last === -1 ? steps : steps.slice(last + 1);
  };
  const [undos, redos] = [left(editing.undos), left(editing.redos)];
  return undos === editing.undos && redos === editing.redos
    ? editing
    : { ...editing, undos, redos, going: undos.length === 0 ? undefined : editing.going };
};
