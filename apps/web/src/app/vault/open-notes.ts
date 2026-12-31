import type { Canvas } from "@kushi/core/core/canvas/index.ts";
import type { SavedNote } from "@kushi/core/core/saving/index.ts";
import type { NodeId } from "@kushi/core/core/panes/index.ts";
import type { Day } from "@kushi/core/core/tasks/index.ts";
import type { NoteFile, NotePath } from "@kushi/core/core/vault/index.ts";
import type {
  MovePlan,
  OutsideStep,
  Replacement,
  TextCount,
} from "@kushi/core/editor/core/index.ts";
import type { Folding } from "../../editor/view/index.ts";
import type { PaneOfNote, ShownNote } from "./note-editing.ts";

/** A note or a canvas (白板) open on screen, as moving and deleting its file need it. */
export type OpenFile = {
  /**
   * Stops writing the file, for it to move: resolves once the write
   * in progress, if any, has ended, to a function that starts writing
   * again, changes made meanwhile included. Until then they wait.
   */
  readonly hold: () => Promise<() => void>;
  /** The file moved to `path`: its changes are written there from now on. */
  readonly movedTo: (path: NotePath) => void;
  /** Whether it has changes not yet written, or being written. */
  readonly pending: () => boolean;
  /**
   * The file went to the trash, every change with it: nothing more
   * is typed or written, and no notice about it stays.
   */
  readonly deleted: () => void;
};

/** How long a note is, or of it what is `selected`. */
export type Counted = TextCount & { readonly selected: boolean };

/** A note as one pane (窗格) shows it: what is its own there, not of the text. */
export type NoteInPane = {
  readonly pane: NodeId;
  /** Whether that is the pane in use (正在用的窗格). */
  readonly inUse: () => boolean;
  /** Opens the choice of what becomes of its caret's line as a task; undefined while it is no checkbox. */
  readonly chooseTask: () => (() => void) | undefined;
  /** 全部收合, 全部展開 and 收合或展開這一節 there; undefined while no heading or list item can fold. */
  readonly folding: () => Folding | undefined;
  /** How long what is selected there is, or with nothing selected the whole note. */
  readonly counted: () => Counted;
  /** Focuses the editor there, the caret at the note's start. */
  readonly focusAtStart: () => void;
};

/**
 * A note open in one pane or in several: its text, its undo history and its
 * saving are here once, whichever pane it is typed in (`openForPanes`); each
 * pane adds what is its own (`showIn`). It is open until the last one goes.
 */
export type OpenNote = OpenFile & {
  /** The note's text, changes not yet written included. */
  readonly text: () => string;
  /** Makes the link rewrites of a move, given for that text, there (`NoteContent.replace`): saving them alone is no modification (修改). */
  readonly rewriteLinks: (replacementsFor: (text: string) => readonly Replacement[]) => void;
  /** `step` was done outside the note just now: undoing in it takes that back in its turn (`NoteContent.addOutsideStep`). */
  readonly addOutsideStep: (step: OutsideStep) => void;
  /** Whether it is a file by now, not a day whose note is still to be made. */
  readonly isMade: () => boolean;
  /** Whether its file is not where it was any more, which the person has yet to decide about. */
  readonly isGone: () => boolean;
  /** The day it is to be made for, until it is. */
  readonly toBeMadeFor: () => Day | undefined;
  /** Resolves once an input method composes no word in it (`NoteContent.composed`). */
  readonly composed: () => Promise<void>;
  /** `file` was read where it is: shown, when it is not what is known here. */
  readonly wasRead: (file: NoteFile) => void;
  /** Keeps it open for a pane about to show it. Returns a function that lets go. */
  readonly keepOpen: () => () => void;
  /** Shows it in a pane. */
  readonly showIn: (pane: PaneOfNote) => ShownNote;
  /** It in the pane `pane`, or with none given in the one in use; undefined when it is not shown there. */
  readonly inPane: (pane?: NodeId) => NoteInPane | undefined;
  /** Has the next pane that shows it begin as `pane` is now: scrolled and folded so, its caret there. Returns a function that calls that off. */
  readonly nextBeginsAs: (pane: NodeId) => () => void;
};

/**
 * What an open canvas made of files that moved: `Written`, it names them, or
 * links to them, where they are, and is saved so; `TooLarge`, it does, but its changes are
 * over the size limit, so its file stays as it was until they are smaller;
 * `Unchanged`, it names none of them; `NotHeld`, it can save nothing now (its
 * file is over the limit, or no canvas), so its file is anyone's to write,
 * as a closed one's.
 */
export type FilesMoved = "Written" | "TooLarge" | "Unchanged" | "NotHeld";

/** A canvas open in one pane or in several, as a move that changes the files it names needs it. */
export type OpenCanvas = OpenFile & {
  /**
   * Has it name the files `plan` moved where they are now, and the links in
   * its text cards point there, in what it holds, changes not yet written
   * included: saving that alone is no modification (修改). It is told while
   * it is still at its path from before the move.
   */
  readonly filesMoved: (plan: MovePlan) => FilesMoved;
  /** The canvas, changes not yet written included; undefined while it holds none, its file gone or no canvas. */
  readonly canvas: () => Canvas | undefined;
  /** Its file was written, and not by it: what that holds now is shown. */
  readonly readAgain: () => void;
};

/**
 * The changes of a note closed before they could be written (over the
 * vault's size limit, or the note not made yet), for the next editor on it
 * to start from.
 */
export type Unwritten = {
  readonly text: string;
  /** The note as last written, which the changes are based on. */
  readonly saved: SavedNote;
  /** For a note not made yet, what it started with: changed back to that, it is not made. */
  readonly start?: string;
  /** Stops the closed note's own attempts to write them: the next editor writes them now. */
  readonly release: () => void;
};

/** The note name in a pane, for `OpenNotes.editName`. */
export type NameEditor = { readonly inUse: () => boolean; readonly edit: () => void };

/**
 * The notes and the canvases (白板) open in the panes (窗格), by path, each
 * once however many show it, so an edit Kushi makes to one from outside
 * (links a move rewrote) goes through what is open: writing the file under it
 * would have the next save keep both versions.
 */
export type OpenNotes = {
  /** Adds the note open at `path`. Returns a function that removes it. */
  readonly add: (path: NotePath, note: OpenNote) => () => void;
  /** One more pane shows the note at `path` now, for `focusOnceOpen`. */
  readonly shown: (path: NotePath) => void;
  /** The note open at `path`, if it is. */
  readonly get: (path: NotePath) => OpenNote | undefined;
  /** The daily note of `day`, open and not made yet, wherever it is to go: the settings may have changed that since. */
  readonly toBeMadeFor: (day: Day) => OpenNote | undefined;
  /** The note open in the pane `pane`, if it shows one. */
  readonly shownIn: (pane: NodeId) => OpenNote | undefined;
  /** Adds the canvas open at `path`. Returns a function that removes it. */
  readonly addCanvas: (path: NotePath, canvas: OpenCanvas) => () => void;
  /** The canvas open at `path`, if one is. */
  readonly canvasAt: (path: NotePath) => OpenCanvas | undefined;
  /** The note or the canvas open at `path`, if one is. */
  readonly fileAt: (path: NotePath) => OpenFile | undefined;
  /**
   * Focuses the editor on the note at `path`, the caret at its start, once
   * the pane in use shows it: a note just created, about to open. Only the
   * last asked for, and only until that pane shows another note after it.
   */
  readonly focusOnceOpen: (path: NotePath) => void;
  /**
   * Edits the note name of the note at `path`, all of it selected: at once
   * while the pane in use shows it (改名 from ⋯ or the command palette), or
   * else once that does (a note just created, to be named). Only the last
   * asked for waits.
   */
  readonly editName: (path: NotePath) => void;
  /**
   * Adds the note name a pane shows for the note at `path`: `edit` puts it in
   * editing, for `editName`; called now if that was asked for before, and
   * the pane is `inUse`. Returns a function that removes it.
   */
  readonly addNameEditor: (path: NotePath, name: NameEditor) => () => void;
  /** Keeps the changes of the note at `path`, closed before they could be written. */
  readonly keepUnwritten: (path: NotePath, changes: Unwritten) => void;
  /** Forgets `changes`, written after all, unless others were kept for `path` since. */
  readonly forgetUnwritten: (path: NotePath, changes: Unwritten) => void;
  /** The text of the changes kept for the note at `path`, if any, which stay kept. */
  readonly unwrittenText: (path: NotePath) => string | undefined;
  /** Whether changes are kept for the note at `path`. */
  readonly hasUnwritten: (path: NotePath) => boolean;
  /** The notes changes are kept for. */
  readonly unwrittenPaths: () => readonly NotePath[];
  /** The changes kept for the note at `path`, if any, no longer kept. */
  readonly takeUnwritten: (path: NotePath) => Unwritten | undefined;
  /** Calls `listener` whenever a note opened in a pane, closed, moved, was made or gone, or had its text changed. */
  readonly subscribe: (listener: () => void) => () => void;
  /** The text of an open note changed, its file was made, or one more pane shows it. */
  readonly changed: () => void;
};

export const createOpenNotes = (): OpenNotes => {
  const notes = new Map<NotePath, OpenNote>();
  const canvases = new Map<NotePath, OpenCanvas>();
  const unwritten = new Map<NotePath, Unwritten>();
  const listeners = new Set<() => void>();
  let telling = false;
  /** Once for all that changes in one step: a note moved is not gone in between. */
  const changed = () => {
    if (telling || listeners.size === 0) return;
    telling = true;
    queueMicrotask(() => {
      telling = false;
      for (const listener of listeners) listener();
    });
  };
  let toFocus: NotePath | undefined;
  const names = new Map<NotePath, readonly NameEditor[]>();
  let nameToEdit: NotePath | undefined;
  /** Whether the editor on `toFocus` was focused yet. */
  let focused = false;
  const focusIfAsked = (path: NotePath) => {
    const shown = notes.get(path)?.inPane();
    if (shown === undefined) return;
    // Kept until another note opens after it: React's strict mode adds the same editor twice.
    if (path === toFocus) {
      focused = true;
      shown.focusAtStart();
    } else if (focused) {
      toFocus = undefined;
    }
  };
  return {
    add: (path, note) => {
      notes.set(path, note);
      focusIfAsked(path);
      changed();
      return () => {
        if (notes.get(path) === note) notes.delete(path);
        changed();
      };
    },
    shown: focusIfAsked,
    get: (path) => notes.get(path),
    toBeMadeFor: (day) => [...notes.values()].find((note) => note.toBeMadeFor() === day),
    shownIn: (pane) => [...notes.values()].find((note) => note.inPane(pane) !== undefined),
    addCanvas: (path, canvas) => {
      canvases.set(path, canvas);
      return () => {
        if (canvases.get(path) === canvas) canvases.delete(path);
      };
    },
    canvasAt: (path) => canvases.get(path),
    fileAt: (path) => notes.get(path) ?? canvases.get(path),
    focusOnceOpen: (path) => {
      toFocus = path;
      focused = false;
    },
    editName: (path) => {
      const name = names.get(path)?.find(({ inUse }) => inUse());
      nameToEdit = name === undefined ? path : undefined;
      name?.edit();
    },
    addNameEditor: (path, name) => {
      names.set(path, [...(names.get(path) ?? []), name]);
      if (nameToEdit === path && name.inUse()) {
        nameToEdit = undefined;
        name.edit();
      }
      return () => {
        const left = names.get(path)?.filter((one) => one !== name) ?? [];
        if (left.length > 0) names.set(path, left);
        else names.delete(path);
      };
    },
    keepUnwritten: (path, changes) => {
      unwritten.set(path, changes);
    },
    forgetUnwritten: (path, changes) => {
      if (unwritten.get(path) === changes) unwritten.delete(path);
    },
    unwrittenText: (path) => unwritten.get(path)?.text,
    hasUnwritten: (path) => unwritten.has(path),
    unwrittenPaths: () => [...unwritten.keys()],
    takeUnwritten: (path) => {
      const changes = unwritten.get(path);
      unwritten.delete(path);
      return changes;
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    changed,
  };
};
