/**
 * The text of a note being edited and its undo history, which every view of
 * it shares: there is one of each, however many panes (窗格) show the note. A
 * view has only what is its own (its selection, its folds, what is drawn),
 * and is told of each change made in another.
 *
 * While an input method composes in a view, the browser edits what is on
 * screen there and the text is not changed by anyone else, so that the lines
 * composed on stay where they were: what comes meanwhile waits until the
 * composition ends, and what is composed is in the text only then.
 */
import type { TaskStatus } from "../../core/tasks/index.ts";
import { changeBetween } from "./folds.ts";
import type { Edit, EditorState, LineChange } from "./edit-intents.ts";
import {
  changesText,
  type EditKind,
  emptyHistory,
  type History,
  type OutsideStep,
  passOutside,
  recordEdit,
  recordOutside,
  redo,
  type RemovalStep,
  undo,
} from "./history.ts";
import { type ImageLinkFates, imageLinkRewriter } from "./image-links.ts";
import {
  type EmbedPlace,
  exactChange,
  imageNowAt,
  imagePutBack,
  passRemoval,
  recordRemoval,
  type RemovedImage,
  removedImage,
  removeImage,
} from "./image-removal.ts";
import type { Replacement } from "./link-rewrite.ts";
import { type NoteText, serializeNoteText } from "./note-text.ts";
import { noteTitleIn, titleReplacement } from "./note-title.ts";
import { replaceInHistory, replaceRanges, type ReplacementsFor } from "./replacing.ts";
import { caret, type Position, type Selection } from "./selection.ts";
import {
  linkTask,
  parseNote,
  setTaskLines,
  type TaskLineChange,
  taskLinesOf,
  withLineReplaced,
} from "./task-lines.ts";
import { beginningOf, followSelection } from "./follow-change.ts";

/** What task lines of `note` are to say, those in `typing` still being typed (see `NoteContent.alignTaskLines`). */
export type AlignTaskLines = (
  note: NoteText,
  typing: ReadonlySet<number>,
) => readonly TaskLineChange[];

/** A change of the text made elsewhere than in the view told of it. */
export type ContentChange = {
  /** The text now. */
  readonly note: NoteText;
  /** Which lines of what the view had it replaced. */
  readonly change: LineChange;
  /** Whether any of it reads another way; else only `note` is another object. */
  readonly changed: boolean;
  /** Where the view's selection goes. */
  readonly selection: Selection;
  /** Another version of the note took the place of the one there was (`NoteContent.replaceAll`). */
  readonly another: boolean;
};

/** What a view of the content does for it. */
export type ContentView = {
  /** Its selection now, wherever the browser moved it to. */
  readonly selection: () => Selection;
  /** The line typed on in it: the caret's, while it has the focus. */
  readonly typingLine: () => number | undefined;
  /** The composition in it is over, whether the browser said so yet or not: what it left on screen goes into the text. */
  readonly finishComposing: () => void;
  /** Draws what was changed elsewhere, its selection and what is in sight staying where they are. */
  readonly follow: (change: ContentChange) => void;
};

/** The content as one view has it. */
export type ContentInView = {
  /**
   * Records `edit`, made here of `before`, at `at` (in milliseconds). Returns
   * whether it changes any text. The view draws it, then calls `tell`.
   */
  readonly record: (before: EditorState, edit: Edit, kind: EditKind, at: number) => boolean;
  /**
   * Takes back the last edit, wherever it was made, or makes it again;
   * undefined when there is none, or it was done outside the note
   * (`addOutsideStep`). The view draws it, then calls `tell`.
   */
  readonly undo: () => Edit | undefined;
  readonly redo: () => Edit | undefined;
  /** Has the other views, and who listens, know of what was just recorded. */
  readonly tell: () => void;
  /** A composition begins here, or it ended. */
  readonly composing: (on: boolean) => void;
  /** Makes what waited for the composition, in turn. */
  readonly runWaiting: () => void;
  /**
   * Runs `edit`, something done in this view, now, or once the composition in
   * another ends. One in a view the focus has left is over.
   */
  readonly whenFree: (edit: () => void) => void;
  /** The view goes; the content stays. */
  readonly leave: () => void;
};

/** The note's title (its property `title`) being typed above the text. */
export type TitleEdit = {
  /**
   * Has the note say `title`, and nothing else in it change: all that is set
   * until `end` is one undo step. Nothing for a note that has no title. Made
   * at once, or during a composition in the text once it ends.
   */
  readonly set: (title: string) => void;
  /** Has the note say what it did before any of that, as it was written. */
  readonly revert: () => void;
  /** Nothing more is typed: what comes next is another step. */
  readonly end: () => void;
};

export type NoteContent = {
  readonly note: () => NoteText;
  /** The note's raw text. */
  readonly text: () => string;
  /** What there is to undo, and to redo, now. */
  readonly history: () => History;
  /**
   * Calls `listener` each time the text changes: typing, deleting, pasting,
   * cutting, undo, redo, in any view. Not when only a selection moves, and not during a
   * composition, only once it ends. Returns a function that unsubscribes.
   */
  readonly onTextChange: (listener: () => void) => () => void;
  /**
   * Makes the replacements `replacementsFor` gives for the note's text, an
   * edit from outside the editor (links a move rewrote), each selection
   * moving with the text around it, and those it gives for every text there
   * is to undo and redo to: no undo step, so undoing brings no link back to
   * where nothing is any more. Made at once, or during a composition once it
   * ends, on the text as it is then.
   */
  readonly replace: (replacementsFor: ReplacementsFor) => void;
  /** `step` was done outside the note just now: undoing in it takes that back in its turn. */
  readonly addOutsideStep: (step: OutsideStep) => void;
  /**
   * Takes the image that was at `place` of `asked`, the note as it was some
   * time ago, out of it: an undo step of its own, which `step` goes with.
   * Returns what was taken out; undefined when the image is not there any
   * more. Not for during a composition: wait for `composed` first.
   */
  readonly removeImage: (
    asked: NoteText,
    place: EmbedPlace,
    step: RemovalStep,
  ) => RemovedImage | undefined;
  /**
   * Puts the image `removed`, which `step` went with, back: in its turn
   * among the undo steps when it is next, else as if it had never been taken
   * out, what was typed since staying. Nothing when it is back already. Not
   * for during a composition either.
   */
  readonly putImageBack: (step: RemovalStep, removed: RemovedImage) => void;
  /**
   * Links the checkbox on `line` to the task `id` in the task store, or to
   * none: an undo step of its own (see `NoteTasks.linkMoved`).
   */
  readonly linkTask: (line: number, id: string | undefined) => void;
  /** Begins typing the note's title. */
  readonly editTitle: () => TitleEdit;
  /**
   * Has every line of the tasks of `statuses`, by ID, say the status given:
   * an undo step of its own. Made at once, or during a composition once it
   * ends.
   */
  readonly setTaskStatuses: (statuses: ReadonlyMap<string, TaskStatus>) => void;
  /**
   * Has the note's task lines say what `align` gives for them, as their
   * tasks do: no undo step, the carets and the pages staying where they are.
   * `align` is given the lines whose title is still being typed. Made at
   * once, or during a composition once it ends.
   */
  readonly alignTaskLines: (align: AlignTaskLines) => void;
  /**
   * Changes the links to images that were stored under another name, or not
   * at all, in the text and in all there is to undo and redo: no undo step.
   * Made at once, or during a composition once it ends.
   */
  readonly settleImageLinks: (fates: ImageLinkFates) => void;
  /**
   * Has `text`, another version of the note, in place of the one there is,
   * with nothing to undo. Who listens for changes made here is not told. Not
   * for during a composition: wait for `composed` first.
   */
  readonly replaceAll: (text: string) => void;
  /** Whether an input method composes in any view. */
  readonly composing: () => boolean;
  /** Resolves once none does. */
  readonly composed: () => Promise<void>;
  /** Adds a view. */
  readonly show: (view: ContentView) => ContentInView;
};

/** `kept`, the undo history the note was left with, is of `text` (`KeptHistories`). */
export const createNoteContent = (text: string, kept: History = emptyHistory): NoteContent => {
  let note = parseNote(text);
  let history = kept;
  const views = new Set<ContentView>();
  const listeners = new Set<() => void>();
  /** The view a composition is in progress in. */
  let composer: ContentView | undefined;
  /** What is to be made once that ends. */
  const waiting: (() => void)[] = [];
  const composedWaiters: (() => void)[] = [];
  /** The view that made the last edit: undo steps do not grow from one view to another. */
  let lastEdited: ContentView | undefined;
  /** What the view that edits has recorded and not told of yet. */
  let untold:
    | {
        readonly before: NoteText;
        readonly change: LineChange;
        readonly changed: boolean;
        /** See `followSelection`. */
        readonly began: Position;
      }
    | undefined;

  const tellListeners = () => {
    for (const listener of listeners) listener();
  };

  const whenComposed = (edit: () => void) => {
    if (composer === undefined) edit();
    else waiting.push(edit);
  };

  const runWaiting = () => {
    if (composer !== undefined) return;
    for (const run of waiting.splice(0)) run();
    for (const resolve of composedWaiters.splice(0)) resolve();
  };

  /** Where an edit from outside is made: in the view typed in, or else the last one that was. */
  const leading = (): ContentView | undefined => {
    const typedIn = [...views].find((view) => view.typingLine() !== undefined);
    if (typedIn !== undefined) return typedIn;
    return lastEdited !== undefined && views.has(lastEdited) ? lastEdited : [...views][0];
  };

  /** Makes `edit` from outside the views, each selection going where it would leave it. */
  const makeOutside = <Made extends Edit>(
    edit: (before: EditorState) => Made,
    record: (before: EditorState, made: Made) => void,
  ) => {
    const lead = leading();
    const before = { note, selection: lead?.selection() ?? caret(0, 0) };
    const made = edit(before);
    record(before, made);
    const told = [...views].map((view) => {
      const { selection } =
        view === lead ? made.state : edit({ note: before.note, selection: view.selection() }).state;
      return { view, selection };
    });
    ({ note } = made.state);
    const { change } = made;
    for (const { view, selection } of told) {
      view.follow({ note, change, changed: true, selection, another: false });
    }
    tellListeners();
  };

  const asStep = (before: EditorState, edit: Edit) => {
    history = recordEdit(history, before, edit, "alone", 0);
  };

  const asTitle = (before: EditorState, edit: Edit) => {
    history = recordEdit(history, before, edit, "title", 0);
  };

  const editTitle = (): TitleEdit => {
    /** The line the title is on, as it was before it was typed. */
    let was: string | undefined;
    const write = (replacementNow: () => Replacement | undefined) =>
      whenComposed(() => {
        const replacement = replacementNow();
        if (replacement !== undefined) {
          makeOutside((before) => replaceRanges(before, [replacement]), asTitle);
        }
      });
    /** The whole line `replacement` is on. */
    const lineOf = ({ line }: Replacement) => note.lines[line]?.text ?? "";
    return {
      set: (title) =>
        write(() => {
          if (noteTitleIn(note) === title) return undefined;
          const replacement = titleReplacement(note, title);
          if (replacement !== undefined) was ??= lineOf(replacement);
          return replacement;
        }),
      revert: () =>
        write(() => {
          const now = titleReplacement(note, "");
          if (was === undefined || now === undefined || lineOf(now) === was) return undefined;
          return { line: now.line, from: 0, to: lineOf(now).length, text: was };
        }),
      end: () =>
        whenComposed(() => {
          if (history.undo.at(-1)?.kind !== "title") return;
          history = { ...history, newestStepGrows: false };
        }),
    };
  };

  return {
    note: () => note,
    text: () => serializeNoteText(note),
    history: () => history,
    onTextChange: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    replace: (replacementsFor) =>
      whenComposed(() => {
        const replacements = replacementsFor(serializeNoteText(note));
        const inHistory = () => {
          history = replaceInHistory(history, replacementsFor);
        };
        // Taken out since, a link may only be in what there is to undo.
        if (replacements.length === 0) inHistory();
        else makeOutside((before) => replaceRanges(before, replacements), inHistory);
      }),
    addOutsideStep: (step) => {
      const selection = leading()?.selection() ?? caret(0, 0);
      history = recordOutside(history, { note, selection }, step);
    },
    removeImage: (asked, place, step) => {
      const now = imageNowAt(asked, place, note);
      const removed = now && removedImage(note, now);
      if (now === undefined || removed === undefined) return undefined;
      makeOutside(
        (before) => removeImage(before, now),
        (before, edit) => {
          history = recordRemoval(history, before, edit, now, step);
        },
      );
      return removed;
    },
    putImageBack: (step, removed) => {
      const back = imagePutBack(history, note, step, removed);
      if (back === undefined) return;
      const change = exactChange(note, back.note);
      makeOutside(
        (before) => ({
          state: {
            note: back.note,
            selection: followSelection(before.note, back.note, change, before.selection),
          },
          change,
        }),
        () => {
          ({ history } = back);
        },
      );
    },
    linkTask: (line, id) => {
      const asked = note;
      whenComposed(() => {
        // Where the line is by now, when something was composed first.
        const { focus } = followSelection(asked, note, changeBetween(asked, note), caret(line, 0));
        const before = { note, selection: caret(focus.line, 0) };
        if (!changesText(before, linkTask(before, focus.line, id))) return;
        makeOutside((state) => linkTask(state, focus.line, id), asStep);
      });
    },
    editTitle,
    setTaskStatuses: (statuses) =>
      whenComposed(() => {
        const changes = taskLinesOf(note).flatMap(({ id, line, status: was }) => {
          const status = statuses.get(id);
          return status === undefined || status === was ? [] : [{ line, status }];
        });
        if (changes.length > 0) makeOutside((before) => setTaskLines(before, changes), asStep);
      }),
    alignTaskLines: (align) =>
      whenComposed(() => {
        const typing = new Set([...views].flatMap((view) => view.typingLine() ?? []));
        const changes = align(note, typing);
        if (changes.length === 0) return;
        makeOutside(
          (before) => setTaskLines(before, changes),
          (_, { replaced }) => {
            history = withLineReplaced(history, replaced);
          },
        );
      }),
    settleImageLinks: (fates) =>
      whenComposed(() => {
        if (fates.size === 0) return;
        const rewriter = imageLinkRewriter(fates);
        const settleHistory = () => {
          history = rewriter.history(history);
        };
        const { change } = rewriter.edit({ note, selection: caret(0, 0) });
        // Undone meanwhile, a link is only in what there is to redo.
        if (change.removed === 0) settleHistory();
        else makeOutside(rewriter.edit, settleHistory);
      }),
    replaceAll: (another) => {
      composer?.finishComposing();
      const now = parseNote(another);
      const change = changeBetween(note, now);
      const told = [...views].map((view) => ({
        view,
        selection: followSelection(note, now, change, view.selection()),
      }));
      note = now;
      history = emptyHistory;
      for (const { view, selection } of told) {
        view.follow({ note, change, changed: true, selection, another: true });
      }
    },
    composing: () => composer !== undefined,
    composed: () =>
      composer === undefined
        ? Promise.resolve()
        : new Promise((resolve) => composedWaiters.push(() => resolve())),
    show: (view) => {
      views.add(view);
      const moveInHistory = (move: typeof undo): Edit | undefined => {
        const way = move === undo ? "undo" : "redo";
        for (;;) {
          const outside = passOutside(history, way);
          const passed = outside ?? (move === undo ? passRemoval(history) : undefined);
          if (passed === undefined) break;
          ({ history } = passed);
          if ("begun" in passed ? passed.begun : passed.waits) return undefined;
        }
        const step = history[way].at(-1);
        const moved = move(history);
        if (moved === undefined || step === undefined) return undefined;
        const before = note;
        ({ history } = moved);
        ({ note } = moved.edit.state);
        lastEdited = view;
        // Only steps that changed the text are kept, so moving through one always does.
        untold = {
          before,
          change: moved.edit.change,
          changed: true,
          began: beginningOf(step.before.selection, step.after.selection),
        };
        if (move === redo) step.removal?.step.redone();
        return moved.edit;
      };
      return {
        record: (before, edit, kind, at) => {
          if (lastEdited !== view) history = { ...history, newestStepGrows: false };
          lastEdited = view;
          history = recordEdit(history, before, edit, kind, at);
          ({ note } = edit.state);
          const changed = changesText(before, edit);
          untold = {
            before: before.note,
            change: edit.change,
            changed,
            began: beginningOf(before.selection, edit.state.selection),
          };
          return changed;
        },
        undo: () => moveInHistory(undo),
        redo: () => moveInHistory(redo),
        tell: () => {
          if (untold === undefined) return;
          const { before, change, changed, began } = untold;
          untold = undefined;
          for (const other of [...views]) {
            if (other === view) continue;
            const selection = followSelection(before, note, change, other.selection(), began);
            other.follow({ note, change, changed, selection, another: false });
          }
          if (changed) tellListeners();
        },
        composing: (on) => {
          if (on) {
            if (composer !== undefined && composer !== view) composer.finishComposing();
            composer = view;
          } else if (composer === view) {
            composer = undefined;
          }
        },
        runWaiting,
        whenFree: (edit) => {
          if (composer !== undefined && composer !== view && composer.typingLine() === undefined) {
            composer.finishComposing();
          }
          if (composer === undefined || composer === view) edit();
          else waiting.push(edit);
        },
        leave: () => {
          views.delete(view);
          if (composer === view) {
            composer = undefined;
            runWaiting();
          }
        },
      };
    },
  };
};
