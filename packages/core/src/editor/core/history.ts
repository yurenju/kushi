import { unreachable } from "../../lib/result/index.ts";
import type { EditIntent, Edit, EditorState, LineChange, TaskLinkChange } from "./edit-intents.ts";
import type { Embed } from "./inline.ts";
import type { NoteText } from "./note-text.ts";
import { comparePositions } from "./selection.ts";

/**
 * How an edit joins undo steps. A run of typing, of Backspace or of Delete
 * makes one step; an edit that stands alone (Enter, paste, cut, indent,
 * toggling a task) is always a step of its own. So is a title typed above the
 * text, from its first character to its last, however long that takes.
 */
export type EditKind = "typing" | "deleteBackward" | "deleteForward" | "title" | "alone";

/**
 * One undo step: the state before its first edit and after its last, and
 * which lines changed between the two (in the `before` note's terms).
 */
type UndoStep = {
  readonly before: EditorState;
  readonly after: EditorState;
  readonly change: LineChange;
  readonly kind: EditKind;
  /** When the step's last edit was made, in milliseconds. */
  readonly at: number;
  /** See `Edit.taskLink`. */
  readonly taskLink?: TaskLinkChange;
  /** What was done, for a step that changed nothing of the note itself. */
  readonly outside?: OutsideStep;
  /** The image the step took out of the note, for one whose file goes with it. */
  readonly removal?: { readonly step: RemovalStep; readonly embed: Embed };
};

/**
 * Something done outside the note that undoing in it takes back, in its turn
 * among the edits: an image of it converted to WebP. `undo` and `redo` begin
 * that, and return whether there was anything to do: one taken back
 * elsewhere already is no step any more.
 */
export type OutsideStep = { readonly undo: () => boolean; readonly redo: () => boolean };

/**
 * What goes with taking an image out of a note (刪除圖片): its file, which
 * may have gone to the trash and is to be back before the link is. `undo`
 * tells whether the link can be back now; "waits" when getting the file back
 * has begun, after which the link is put back (`NoteContent.putImageBack`);
 * "gone" when the file cannot come back, so that the step is none any more.
 * `redone`: the image was taken out again.
 */
export type RemovalStep = {
  readonly undo: () => "now" | "waits" | "gone";
  readonly redone: () => void;
};

/**
 * The undo and redo stacks, newest step last. `newestStepGrows` is whether
 * the newest undo step may still take in the next edit: not after an undo
 * or redo, nor after an edit that stands alone.
 */
export type History = {
  readonly undo: readonly UndoStep[];
  readonly redo: readonly UndoStep[];
  readonly newestStepGrows: boolean;
};

export const emptyHistory: History = { undo: [], redo: [], newestStepGrows: false };

/** The most undo steps kept; past this the oldest is dropped. */
export const UNDO_STEP_LIMIT = 500;

/** A pause longer than this, in milliseconds, starts a new undo step. */
export const STEP_PAUSE_MS = 1000;

export const editKindOf = (intent: EditIntent): EditKind => {
  switch (intent._tag) {
    case "InsertText":
      return "typing";
    case "DeleteBackward":
      return "deleteBackward";
    case "DeleteForward":
      return "deleteForward";
    case "Paste":
    case "InsertLineBreak":
    case "InsertBreakInItem":
    case "IndentItem":
    case "OutdentItem":
    case "ToggleTask":
    case "DeleteSelection":
    case "CompleteLink":
    case "InsertImages":
      return "alone";
    default:
      return unreachable(intent);
  }
};

/**
 * The history once `edit`, made from `before` at time `at`, is recorded. An
 * edit that changes no text is not recorded. It joins the newest undo step
 * when both are the same kind of typing or deleting, it starts where that
 * step left the selection, and it comes within `STEP_PAUSE_MS` of it; of a
 * title, always. A title back as it was is no step any more. Recording
 * empties the redo stack.
 */
export const recordEdit = (
  history: History,
  before: EditorState,
  edit: Edit,
  intended: EditKind,
  at: number,
): History => {
  if (!changesText(before, edit)) return history;
  const kind = edit.alone === true ? "alone" : intended;
  const last = history.undo.at(-1);
  if (
    last !== undefined &&
    history.newestStepGrows &&
    last.kind === kind &&
    (kind === "title" || (at - last.at <= STEP_PAUSE_MS && sameSelection(last.after, before)))
  ) {
    const merged: UndoStep = {
      before: last.before,
      after: edit.state,
      change: composeChanges(last.before.note, { state: last.after, change: last.change }, edit),
      kind,
      at,
    };
    if (
      kind === "title" &&
      !changesText(last.before, { state: merged.after, change: merged.change })
    ) {
      return { undo: history.undo.slice(0, -1), redo: [], newestStepGrows: false };
    }
    return { undo: history.undo.with(-1, merged), redo: [], newestStepGrows: true };
  }
  const added: UndoStep = {
    before,
    after: edit.state,
    change: edit.change,
    kind,
    at,
    ...(edit.taskLink === undefined ? {} : { taskLink: edit.taskLink }),
  };
  return {
    undo: [...history.undo, added].slice(-UNDO_STEP_LIMIT),
    redo: [],
    newestStepGrows: kind !== "alone",
  };
};

/** The history once `outside` was done, the note being in `state`. */
export const recordOutside = (
  history: History,
  state: EditorState,
  outside: OutsideStep,
): History => {
  const change = { from: 0, removed: 0, inserted: 0 };
  const step: UndoStep = { before: state, after: state, change, kind: "alone", at: 0, outside };
  return {
    undo: [...history.undo, step].slice(-UNDO_STEP_LIMIT),
    redo: [],
    newestStepGrows: false,
  };
};

/**
 * The history with the newest step to `move` through off it, if that is one
 * done outside the note: on the other side when that began (`begun`), gone
 * when there was nothing to do.
 */
export const passOutside = (
  history: History,
  move: "undo" | "redo",
): { readonly history: History; readonly begun: boolean } | undefined => {
  const step = history[move].at(-1);
  if (step?.outside === undefined) return undefined;
  const begun = step.outside[move]();
  const other = move === "undo" ? "redo" : "undo";
  return {
    history: {
      ...history,
      [move]: history[move].slice(0, -1),
      [other]: begun ? [...history[other], step] : history[other],
      newestStepGrows: false,
    },
    begun,
  };
};

/**
 * The history with every state in it rewritten by `state`, for a change that
 * is no step: a step that comes to nothing by that goes. `change` gives the
 * lines a step changed, once `before` and `after` are what they are now.
 */
export const rewriteHistory = (
  { undo: undos, redo: redos, newestStepGrows }: History,
  rewrite: {
    readonly state: (state: EditorState) => EditorState;
    readonly change: (step: UndoStep, before: NoteText, after: NoteText) => LineChange;
  },
): History => {
  const rewritten = (step: UndoStep): readonly UndoStep[] => {
    const [before, after] = [rewrite.state(step.before), rewrite.state(step.after)];
    if (before.note === step.before.note && after.note === step.after.note) return [step];
    if (step.outside !== undefined) return [{ ...step, before, after }];
    const change = rewrite.change(step, before.note, after.note);
    const { taskLink } = step;
    const edit = { state: after, change, ...(taskLink === undefined ? {} : { taskLink }) };
    return changesText(before, edit) ? [{ ...step, before, after, change }] : [];
  };
  return { undo: undos.flatMap(rewritten), redo: redos.flatMap(rewritten), newestStepGrows };
};

/**
 * Takes back the newest undo step: the state from before it, and which
 * lines that changes from the current note. Undefined when there is none.
 */
export const undo = (history: History): { history: History; edit: Edit } | undefined => {
  const last = history.undo.at(-1);
  if (last === undefined) return undefined;
  const { from, removed, inserted } = last.change;
  const { taskLink } = last;
  return {
    history: {
      undo: history.undo.slice(0, -1),
      redo: [...history.redo, last],
      newestStepGrows: false,
    },
    edit: {
      state: last.before,
      change: { from, removed: inserted, inserted: removed },
      ...(taskLink === undefined
        ? {}
        : { taskLink: { id: taskLink.id, linked: !taskLink.linked } }),
    },
  };
};

/** Makes the step undone last again. Undefined when there is none. */
export const redo = (history: History): { history: History; edit: Edit } | undefined => {
  const last = history.redo.at(-1);
  if (last === undefined) return undefined;
  return {
    history: {
      undo: [...history.undo, last],
      redo: history.redo.slice(0, -1),
      newestStepGrows: false,
    },
    edit: {
      state: last.after,
      change: last.change,
      ...(last.taskLink === undefined ? {} : { taskLink: last.taskLink }),
    },
  };
};

/** Whether `edit` changed any line, its text or its ending, or brought back the task a line has the ID of. */
export const changesText = (before: EditorState, { state, change, taskLink }: Edit): boolean => {
  if (taskLink !== undefined) return true;
  if (change.removed !== change.inserted) return true;
  for (let index = change.from; index < change.from + change.removed; index++) {
    const old = before.note.lines[index];
    const now = state.note.lines[index];
    if (old?.text !== now?.text || old?.ending !== now?.ending || old?.taskLink !== now?.taskLink) {
      return true;
    }
  }
  return false;
};

const sameSelection = (a: EditorState, b: EditorState): boolean =>
  comparePositions(a.selection.anchor, b.selection.anchor) === 0 &&
  comparePositions(a.selection.focus, b.selection.focus) === 0;

/**
 * The lines changed from `before` to `second.state`, given those `first`
 * changed of it and `second` of that: everything but the lines both kept at
 * the start and at the end.
 */
export const composeChanges = (before: NoteText, first: Edit, second: Edit): LineChange => {
  const originalLines = before.lines.length;
  const middleLines = first.state.note.lines.length;
  const finalLines = second.state.note.lines.length;
  const keptBefore = Math.min(first.change.from, second.change.from);
  const keptAfter = Math.min(
    originalLines - first.change.from - first.change.removed,
    middleLines - second.change.from - second.change.removed,
  );
  return {
    from: keptBefore,
    removed: originalLines - keptBefore - keptAfter,
    inserted: finalLines - keptBefore - keptAfter,
  };
};
