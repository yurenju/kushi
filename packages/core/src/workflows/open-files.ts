/** The files open on screen, as whoever moves, deletes or writes one needs them. */
import type { Canvas } from "../core/canvas/index.ts";
import type { SavedNote } from "../core/saving/index.ts";
import type { NotePath } from "../core/vault/index.ts";
import type { MovePlan } from "../editor/core/index.ts";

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

/** The notes closed before all of their changes could be written. */
export type UnwrittenNotes = {
  /** Whether changes are kept for the note at `path`. */
  readonly hasUnwritten: (path: NotePath) => boolean;
};

/** What a note open on screen says, changes not yet written included, and how its file stands. */
export type OpenNoteText = Pick<OpenFile, "pending"> & {
  /** The note's text, changes not yet written included. */
  readonly text: () => string;
  /** Whether it is a file by now, not a day whose note is still to be made. */
  readonly isMade: () => boolean;
  /** Whether its file is not where it was any more, which the person has yet to decide about. */
  readonly isGone: () => boolean;
};

/** The notes open on screen, for what goes by what they say. */
export type OpenNoteTexts<Note extends OpenNoteText = OpenNoteText> = {
  /** The note open at `path`, if it is. */
  readonly get: (path: NotePath) => Note | undefined;
  /** Calls `listener` whenever a note opened in a pane, closed, moved, was made or gone, or had its text changed. */
  readonly subscribe: (listener: () => void) => () => void;
};

/** Where an open canvas is found while it is open, and what it could not write once it is closed. */
export type OpenCanvasFiles = {
  /** Adds the canvas open at `path`. Returns a function that removes it. */
  readonly addCanvas: (path: NotePath, canvas: OpenCanvas) => () => void;
  /** Keeps the changes of the note at `path`, closed before they could be written. */
  readonly keepUnwritten: (path: NotePath, changes: Unwritten) => void;
  /** Forgets `changes`, written after all, unless others were kept for `path` since. */
  readonly forgetUnwritten: (path: NotePath, changes: Unwritten) => void;
  /** The changes kept for the note at `path`, if any, no longer kept. */
  readonly takeUnwritten: (path: NotePath) => Unwritten | undefined;
};
