import type { NodeId } from "@kushi/core/core/panes/index.ts";
import type { Day } from "@kushi/core/core/tasks/index.ts";
import type { NoteFile, NotePath } from "@kushi/core/core/vault/index.ts";
import type {
  OutsideStep,
  Replacement,
  TextCount,
  NoteContent,
  NoteText,
  TitleEdit,
} from "@kushi/core/editor/core/index.ts";
import type {
  OpenCanvas,
  OpenCanvasFiles,
  OpenFile,
  OpenNoteText,
  OpenNoteTexts,
  Unwritten,
  UnwrittenNotes,
} from "@kushi/core/workflows/open-files.ts";
import type { Folding, NoteOutline } from "../../editor/view/index.ts";
import type { PaneOfNote, ShownNote } from "./note-editing.ts";

/** How long a note is, or of it what is `selected`. */
export type Counted = TextCount & { readonly selected: boolean };

/** A note as one pane (窗格) shows it: what is its own there, not of the text. */
export type NoteInPane = {
  readonly pane: NodeId;
  /** Whether that is the pane in use (正在用的窗格). */
  readonly inUse: () => boolean;
  /** Opens the choice of what becomes of its caret's line as a task; undefined while it is no checkbox. */
  readonly chooseTask: () => (() => void) | undefined;
  /** 全部收合, 全部展開 and 收合或展開這一節 there; undefined while no heading or list item can fold, nor the caret is on a note embedded. */
  readonly folding: () => Folding | undefined;
  /** Its headings there, and going to one (`EditorView.outline`, `showHeading`). */
  readonly outline: () => NoteOutline;
  readonly showHeading: (line: number) => void;
  /** How long what is selected there is, or with nothing selected the whole note. */
  readonly counted: () => Counted;
  /** Focuses the editor there, the caret where it was. */
  readonly focus: () => void;
  /** Focuses the editor there, the caret at the note's start. */
  readonly focusAtStart: () => void;
};

/**
 * A note open in one pane or in several: its text, its undo history and its
 * saving are here once, whichever pane it is typed in (`openForPanes`); each
 * pane adds what is its own (`showIn`). It is open until the last one goes.
 */
export type OpenNote = OpenFile &
  OpenNoteText & {
    /** Makes the link rewrites of a move, given for that text, there (`NoteContent.replace`): saving them alone is no modification (修改). */
    readonly rewriteLinks: (replacementsFor: (text: string) => readonly Replacement[]) => void;
    /** `step` was done outside the note just now: undoing in it takes that back in its turn (`NoteContent.addOutsideStep`). */
    readonly addOutsideStep: (step: OutsideStep) => void;
    /** The note as it is now, for an image in it to be told by its place. */
    readonly note: () => NoteText;
    /** Takes an image out of it, and puts one back (`NoteContent.removeImage`, `putImageBack`). */
    readonly removeImage: NoteContent["removeImage"];
    readonly putImageBack: NoteContent["putImageBack"];
    /** What the note says for its title (筆記標題) as it is now; undefined for nothing. */
    readonly title: () => string | undefined;
    /** Begins typing that above the text (`NoteContent.editTitle`). */
    readonly editTitle: () => TitleEdit;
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

/** The note name in a pane, for `OpenNotes.editName`, or the title over it, for `OpenNotes.editTitle`. */
export type NameEditor = {
  readonly of: "name" | "title";
  readonly inUse: () => boolean;
  readonly edit: () => void;
};

/**
 * The notes and the canvases (白板) open in the panes (窗格), by path, each
 * once however many show it, so an edit Kushi makes to one from outside
 * (links a move rewrote) goes through what is open: writing the file under it
 * would have the next save keep both versions.
 */
export type OpenNotes = OpenCanvasFiles &
  UnwrittenNotes &
  OpenNoteTexts<OpenNote> & {
    /** Adds the note open at `path`. Returns a function that removes it. */
    readonly add: (path: NotePath, note: OpenNote) => () => void;
    /** One more pane shows the note at `path` now, for `focusOnceOpen`. */
    readonly shown: (path: NotePath) => void;
    /** The daily note of `day`, open and not made yet, wherever it is to go: the settings may have changed that since. */
    readonly toBeMadeFor: (day: Day) => OpenNote | undefined;
    /** The note open in the pane `pane`, if it shows one. */
    readonly shownIn: (pane: NodeId) => OpenNote | undefined;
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
     * Whether the note at `path` was asked to open to be written in
     * (`focusOnceOpen`, or `editName` before it is open), as a new one is:
     * in the phone layout any other opens to be read (閱讀).
     */
    readonly opensToWrite: (path: NotePath) => boolean;
    /** It opened: the next time it is as any other. */
    readonly openedToWrite: (path: NotePath) => void;
    /**
     * Edits the note name of the note at `path`, all of it selected: at once
     * while the pane in use shows it (改名 from ⋯ or the command palette), or
     * else once that does (a note just created, to be named). Only the last
     * asked for waits.
     */
    readonly editName: (path: NotePath) => void;
    /** Edits the title (筆記標題) of the note at `path` over its text, all of it selected, where the pane in use shows it (修改標題). */
    readonly editTitle: (path: NotePath) => void;
    /**
     * Adds the note name, or the title, a pane shows for the note at `path`: `edit` puts it in
     * editing, for `editName`; called now if that was asked for before, and
     * the pane is `inUse`. Returns a function that removes it.
     */
    readonly addNameEditor: (path: NotePath, name: NameEditor) => () => void;
    /** The text of the changes kept for the note at `path`, if any, which stay kept. */
    readonly unwrittenText: (path: NotePath) => string | undefined;
    /** The notes open. */
    readonly openPaths: () => readonly NotePath[];
    /** The notes changes are kept for. */
    readonly unwrittenPaths: () => readonly NotePath[];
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
  let toWrite: NotePath | undefined;
  const names = new Map<NotePath, readonly NameEditor[]>();
  const nameInUse = (path: NotePath, what: NameEditor["of"]) =>
    names.get(path)?.find((name) => name.of === what && name.inUse());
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
      toWrite = path;
      focused = false;
    },
    opensToWrite: (path) => path === toWrite,
    openedToWrite: (path) => {
      if (path === toWrite) toWrite = undefined;
    },
    editName: (path) => {
      const name = nameInUse(path, "name");
      nameToEdit = name === undefined ? path : undefined;
      toWrite = nameToEdit;
      name?.edit();
    },
    editTitle: (path) => nameInUse(path, "title")?.edit(),
    addNameEditor: (path, name) => {
      names.set(path, [...(names.get(path) ?? []), name]);
      if (nameToEdit === path && name.of === "name" && name.inUse()) {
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
    openPaths: () => [...notes.keys()],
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
