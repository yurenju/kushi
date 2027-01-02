/**
 * The undo histories of notes no longer open, for as long as the page is:
 * back at a note, its edits can still be taken back. A history is of one
 * text: with another one in the file by then, it is gone, as what it would
 * bring back is from before what others changed.
 */
import type { NotePath } from "../../core/vault/index.ts";
import {
  emptyHistory,
  type History,
  type OutsideStep,
  recordOutside,
  type RemovalStep,
} from "./history.ts";
import { imagePutBack, type RemovedImage } from "./image-removal.ts";
import { withReplacements } from "./link-rewrite.ts";
import { parseNoteText, serializeNoteText } from "./note-text.ts";
import { replaceInHistory, type ReplacementsFor } from "./replacing.ts";
import { caret } from "./selection.ts";
import { parseNote } from "./task-lines.ts";

/** The most notes a history is kept of. */
export const KEPT_HISTORIES = 30;

/**
 * How much all of them together may hold, in lines and characters. A step has
 * the lines of the whole note twice, before and after, each no more than a
 * reference; only the changed ones have text of their own.
 */
export const KEPT_HISTORY_SIZE = 2_000_000;

type Step = History["undo"][number];

const sizeOf = ({ before, after, change }: Step): number => {
  const lines = (from: Step["before"], count: number) =>
    from.note.lines
      .slice(change.from, change.from + count)
      .reduce((size, line) => size + line.text.length, 0);
  return (
    before.note.lines.length +
    after.note.lines.length +
    lines(before, change.removed) +
    lines(after, change.inserted)
  );
};

/** The last of `steps`, no larger together than `room`, and how large they are. */
const lastWithin = (steps: readonly Step[], room: number) => {
  let size = 0;
  let from = steps.length;
  for (const step of steps.toReversed()) {
    const more = sizeOf(step);
    if (size + more > room) break;
    size += more;
    from -= 1;
  }
  return { steps: steps.slice(from), size };
};

type Kept = { readonly text: string; readonly history: History; readonly size: number };

export type KeptHistories = {
  /** Keeps `history` of the note at `path`, left with `text`; of a long one the steps next to be undone. */
  readonly keep: (path: NotePath, text: string, history: History) => void;
  /** The history kept of the note at `path`, which is no longer kept; an empty one unless it was left with `text`. */
  readonly take: (path: NotePath, text: string) => History;
  /**
   * `step` was done outside the note at `path` just now, left meanwhile with
   * `text` (`NoteContent.addOutsideStep`).
   */
  readonly addOutsideStep: (path: NotePath, text: string, step: OutsideStep) => void;
  /**
   * The note at `path`, left meanwhile with `text`, with the image `removed`
   * back in it (`NoteContent.putImageBack`): what to write to its file, and
   * `written` to call once that is done.
   */
  readonly putImageBack: (
    path: NotePath,
    text: string,
    step: RemovalStep,
    removed: RemovedImage,
  ) => { readonly text: string; readonly written: () => void };
  /** Kushi moved or renamed files, each from a path to another. */
  readonly moved: (moves: ReadonlyMap<NotePath, NotePath>) => void;
  /**
   * The links of each note were rewritten in its file, as `replacementsFor`
   * gives it for the note at a path: here they are too (`NoteContent.replace`).
   */
  readonly relinked: (replacementsFor: (path: NotePath) => ReplacementsFor) => void;
  readonly forget: (path: NotePath) => void;
};

export const createKeptHistories = (room = KEPT_HISTORY_SIZE): KeptHistories => {
  /** The one left last is last. */
  let kept = new Map<NotePath, Kept>();
  return {
    keep: (path, text, history) => {
      kept.delete(path);
      const undo = lastWithin(history.undo, room);
      const redo = lastWithin(history.redo, room - undo.size);
      if (undo.steps.length === 0 && redo.steps.length === 0) return;
      kept.set(path, {
        text,
        history: { undo: undo.steps, redo: redo.steps, newestStepGrows: false },
        size: undo.size + redo.size,
      });
      let size = [...kept.values()].reduce((sum, each) => sum + each.size, 0);
      for (const [oldest, each] of kept) {
        if (kept.size <= KEPT_HISTORIES && size <= room) break;
        kept.delete(oldest);
        size -= each.size;
      }
    },
    take: (path, text) => {
      const there = kept.get(path);
      kept.delete(path);
      return there?.text === text ? there.history : emptyHistory;
    },
    addOutsideStep: (path, text, step) => {
      const known = kept.get(path);
      const there = known?.text === text ? known : { text, history: emptyHistory, size: 0 };
      const state = { note: parseNoteText(text), selection: caret(0, 0) };
      kept.set(path, { ...there, history: recordOutside(there.history, state, step) });
    },
    putImageBack: (path, text, step, removed) => {
      const known = kept.get(path);
      const there = known?.text === text ? known : { history: emptyHistory, size: 0 };
      const back = imagePutBack(there.history, parseNote(text), step, removed);
      if (back === undefined) return { text, written: () => undefined };
      const now = serializeNoteText(back.note);
      return {
        text: now,
        written: () => void kept.set(path, { text: now, history: back.history, size: there.size }),
      };
    },
    moved: (moves) => {
      // One that was at a path another moved to is of a file no longer there.
      const goneTo = new Set(moves.values());
      kept = new Map(
        [...kept].flatMap(([path, each]) => {
          const to = moves.get(path);
          if (to === undefined && goneTo.has(path)) return [];
          return [[to ?? path, each] as const];
        }),
      );
    },
    relinked: (replacementsFor) => {
      for (const [path, { text, history, size }] of kept) {
        const inNote = replacementsFor(path);
        const replacements = inNote(text);
        kept.set(path, {
          text:
            replacements.length === 0
              ? text
              : serializeNoteText(withReplacements(parseNoteText(text), replacements)),
          history: replaceInHistory(history, inNote),
          size,
        });
      }
    },
    forget: (path) => void kept.delete(path),
  };
};
