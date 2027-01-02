/**
 * Editing a note and saving it: its text, the editors on it in the panes
 * (窗格), when its file is written, and what comes of a file changed, gone or
 * too large meanwhile.
 */
import {
  type NoteFile,
  type NotePath,
  type NoteTooLarge,
  sameVersion,
  type Vault,
  type FileVersion,
} from "@kushi/core/core/vault/index.ts";
import {
  type AutosaveGroup,
  type Clock,
  createAutosave,
  makeNote,
  type NoteMerger,
  notWritten,
  openForEditing,
  restoreNote,
  type SavedNote,
  saveNote,
} from "@kushi/core/core/saving/index.ts";
import {
  type EditorView,
  type LinkFiles,
  mountEditor,
  type PlaceInNote,
} from "../../editor/view/index.ts";
import { match, panic, unreachable } from "@kushi/core/lib/result/index.ts";
import type { Notices } from "../notice/notices.ts";
import { inPhoneLayout } from "../shell/phone-layout.ts";
import { typingAreaAt } from "../shell/typing-area.ts";
import type { Recorder } from "@kushi/core/sync/diagnostics/index.ts";
import {
  caret,
  countNote,
  countSelected,
  createNoteContent,
  isCollapsed,
  keptFoldsOf,
  mergeByProperties,
  type NoteFolds,
  noteTitleIn,
  openWithFolds,
  type Selection,
} from "@kushi/core/editor/core/index.ts";
import type { NodeId, PaneItem } from "@kushi/core/core/panes/index.ts";
import type { Day } from "@kushi/core/core/tasks/index.ts";
import type { TaskQuestions, TasksOfNote } from "../tasks/note-tasks.ts";
import { asImageRead } from "./image-source.ts";
import { holdPlace, onceOnScreen, onPersonActs } from "./hold-place.ts";
import type { ImageStore } from "./image-store.ts";
import type { ToWebp } from "./to-webp.ts";
import type { LeftNotes } from "./left-notes.ts";
import { type EmbeddedNotes, embeddedIn } from "./embedded-notes.tsx";
import { createLinkOpener } from "./link-opener.ts";
import { onReachedAgain } from "@kushi/core/sync/remote-sync.ts";
import type { Unwritten } from "@kushi/core/workflows/open-files.ts";
import { catchUpCopy } from "@kushi/core/workflows/catch-up-copy.ts";
import { recordingSave } from "@kushi/core/workflows/recording.ts";
import type { ComingBackCheck } from "@kushi/core/workflows/read-again.ts";
import type { NoteInPane, OpenNote, OpenNotes } from "./open-notes.ts";
import { devEditorOptions, showInDev } from "./shown-in-dev.ts";
import { placeImages } from "./placing-images.ts";
import {
  goneKey,
  saveFailedKey,
  showGone,
  showKeptBoth,
  showSaveFailed,
  showTooLarge,
} from "./saving-file.ts";
import { copyMark } from "./file-names.ts";

/** What a note's saving uses of the open vault besides the vault itself. */
type VaultServices = {
  readonly autosaves: AutosaveGroup;
  readonly clock: Clock;
  readonly notices: Notices;
  /** Lists the vault again, for the note list, the file tree and the link suggestions alike. */
  readonly relistVault: () => void;
  /** The note at `path` was written as `version`, at `modifiedAt` when the vault said, or now: the note list has it first. */
  readonly noteWritten: (
    path: NotePath,
    version: FileVersion,
    modifiedAt: number | undefined,
  ) => void;
  /** The vault's files as last listed, for the editor's link suggestions. */
  readonly linkFiles: LinkFiles;
  /** Whether those are only as the vault was last known (`VaultListing.provisional`). */
  readonly filesProvisional: () => boolean;
  /** Adds the note's check for when the person comes back to Kushi; returns a function that removes it. */
  readonly checkOnComingBack: (check: ComingBackCheck) => () => void;
  /** The notes open, which the note is one of until it closes, and the changes kept for notes closed before they were written. */
  readonly openNotes: Pick<
    OpenNotes,
    "add" | "shown" | "keepUnwritten" | "forgetUnwritten" | "takeUnwritten" | "changed"
  >;
  /** What there is to come back to of a note left. */
  readonly leftNotes: Pick<LeftNotes, "histories" | "placeIn" | "left" | "folds" | "moved">;
  /** The tasks the note's task lines are linked to. */
  readonly tasks: TasksOfNote;
  /** Where each save is recorded (診斷紀錄). */
  readonly recorder: Recorder;
  /** Opens something in the pane in use (正在用的窗格). */
  readonly openInUse: (item: PaneItem) => void;
  /** Where the images put in the note are stored, and drawn from until they are. */
  readonly imageStore: ImageStore;
  readonly toWebp: ToWebp;
  /** The notes it embeds (嵌入). */
  readonly embeddedNotes: EmbeddedNotes;
};

/** A pane (窗格) that shows a note, and what the note's text asks of it there. */
export type PaneOfNote = {
  readonly id: NodeId;
  /** Whether it is the pane in use (正在用的窗格). */
  readonly inUse: () => boolean;
  /** Whether it was in use later than the pane `other`. */
  readonly usedAfter: (other: NodeId) => boolean;
  /** Where the editor goes. */
  readonly host: HTMLElement;
  /** Leaves the note for the main area's 「從左邊選一篇筆記。」. */
  readonly leave: () => void;
  /** Has it be the pane in use. */
  readonly use: () => void;
  /** Opens the note at `path`; `beside`, in a pane of its own on the right. */
  readonly open: (path: NotePath, beside?: boolean) => void;
  /** Focuses the note name above the editor: ↑ on the note's first row. Returns whether it did. */
  readonly focusNoteName: () => boolean;
  /** Where what is asked about the tasks of its lines shows. */
  readonly questions: TaskQuestions;
  /** The day the pane is at, while the note is one not made yet. */
  readonly newNote?: NewNote | undefined;
};

/** The editor on a note in one pane. */
export type ShownNote = {
  readonly view: EditorView;
  /** Focuses it, the caret where the note was left, or else at its start. */
  readonly focus: () => void;
  /** It is about to be taken from the page: what is in sight can still be told. */
  readonly leaving: () => void;
  /** Takes it from the pane. The last pane to do so closes the note. */
  readonly close: () => void;
};

/**
 * A note not made yet: a day with no daily note. Its file is made with the
 * first save that has something to write.
 */
export type NewNote = {
  readonly day: Day;
  /** What it starts with: its template's text (範本), or nothing. As long as that is all there is, it is not made. */
  readonly start: string;
  /**
   * Where the note is to be made, or where it was made meanwhile, as the
   * vault is now; or why there is nowhere to make it.
   */
  readonly place: () => Promise<
    | { readonly _tag: "At"; readonly path: NotePath }
    | { readonly _tag: "Nowhere"; readonly why: string | undefined }
  >;
  /** The note is at `path` now, in the editor still open: made there, in whichever pane, or `found` there by `BlankNote.show`. */
  readonly made: (path: NotePath, found: boolean) => void;
  /** Told once the editor is there, and with undefined once it goes. */
  readonly opened: (blank: BlankNote | undefined) => void;
  /** The editor has only what it started with again, and nothing being composed: what was written is taken back. */
  readonly blankAgain: () => void;
};

/** A note not made yet, as long as it is blank: nothing in it but what it started with. */
export type BlankNote = {
  /** What it started with. */
  readonly start: string;
  /** Whether nothing is typed in it, nor being composed. */
  readonly isBlank: () => boolean;
  /**
   * Turns it into the editor of the note found at `path`, unless something
   * is typed by the time that is read. Resolves to false when the note
   * cannot be read.
   */
  readonly show: (path: NotePath) => Promise<boolean>;
};

/**
 * Where a note's file stands for its saving: `notMade` yet; `there`; `gone` (deleted or
 * moved outside Kushi), waiting for the person to choose; `puttingBack`,
 * chosen 存回原處; or `dropped`, chosen 關閉, so nothing is written again.
 */
type Whereabouts = "notMade" | "there" | "gone" | "puttingBack" | "dropped";

/** Whether the page's selection is in `editor`: once it is elsewhere, the editor still knows its own, which nobody sees. */
const showsSelection = (editor: HTMLElement): boolean => {
  const selection = document.getSelection();
  return selection?.isCollapsed === false && editor.contains(selection.anchorNode);
};

/** What is in sight of a note in a pane. */
type InSight = {
  readonly place: PlaceInNote | undefined;
  /** How far its page is scrolled, for when that is not into the text. */
  readonly scrolled: number;
};

/** How a pane that is split from another begins (`OpenNote.nextBeginsAs`). */
type Beginning = InSight & {
  readonly as: NodeId;
  readonly folds: NoteFolds;
  readonly selection: Selection;
};

/** The note in a pane. */
type InPane = {
  readonly pane: PaneOfNote;
  readonly view: EditorView;
  /** What is in sight there, or was as the pane was last on screen. */
  readonly inSight: () => InSight;
};

/** Shows what was `inSight` of the note in `host`, and knows what is from then on, for as long as the page is on screen and after. In a pane (窗格) there is no room for yet, it shows it once there is. */
const watchSight = (host: HTMLElement, view: EditorView, inSight: InSight | undefined) => {
  const scroller = () => typingAreaAt(host).scroller?.() ?? document.scrollingElement;
  let last: InSight = inSight ?? { place: undefined, scrolled: 0 };
  const { place, scrolled } = last;
  /** Not on screen yet since it is to be at a place: until then what is in sight says nothing of the note. */
  let waits = place !== undefined || scrolled !== 0;
  /** The browser is on its way to another entry, and scrolls the page to where it was at that one. */
  let going = false;
  const look = () => {
    if (!going && !waits && host.checkVisibility()) {
      last = { place: view.place(), scrolled: scroller()?.scrollTop ?? 0 };
    }
  };
  const letGo = !waits
    ? undefined
    : onceOnScreen(host, () => {
        waits = false;
        return holdPlace(host, () => {
          if (place !== undefined) view.showPlace(place);
          else scroller()?.scrollTo({ top: scrolled, behavior: "instant" });
        });
      });
  const onPopState = () => {
    look();
    going = true;
  };
  const stopListening = onPersonActs(() => {
    going = false;
  });
  const options = { capture: true, passive: true };
  document.addEventListener("scroll", look, options);
  // Before the router has the page change.
  window.addEventListener("popstate", onPopState, options);
  return {
    /** The page is changing already: scrolled as nobody saw it scroll, it says nothing of the note any more. */
    leaving: () => {
      if ((scroller()?.scrollTop ?? 0) === last.scrolled) look();
    },
    now: () => {
      look();
      return last;
    },
    stop: () => {
      letGo?.();
      stopListening();
      document.removeEventListener("scroll", look, options);
      window.removeEventListener("popstate", onPopState, options);
    },
  };
};

/**
 * Opens the note `file` for the panes that show it (`OpenNote.showIn`), and
 * saves what is typed in them back to it: about a second after typing stops,
 * and at once when the last pane lets go of it (another note opens). There
 * is one text, one undo history and one saving, however many panes show it:
 * two editors that each save would find each other's writes as changes made
 * outside.
 *
 * A file changed outside Kushi gets the text saved as a conflict
 * copy, and the panes show the outside version; where one of the two only
 * followed the note's tasks, they show both changes merged. A write that fails leaves
 * the change in the text and a notice up until a later try (the next
 * change, 再試一次) writes it, even once the note is closed. A file deleted
 * or moved outside Kushi is not written again until the person chooses:
 * put it back where it was (存回原處), or let the changes go (關閉).
 *
 * A note not made yet (`newNote` in place of `file`) starts with `start` and
 * is made by the first save with anything else to write; the editors go on as they
 * are. Closed before that worked, what was written is there when it is
 * opened again.
 *
 * Coming back to Kushi reads the file again: a new version replaces the
 * text when it has no changes not yet written (with changes, the
 * next save keeps both), and a file that is gone says so at once.
 */
export const openForPanes = (
  {
    vault,
    path: openedAt,
    file,
    newNote,
  }: { readonly vault: Vault; readonly path: NotePath } & (
    | { readonly file: NoteFile; readonly newNote?: undefined }
    | { readonly file?: undefined; readonly newNote: NewNote }
  ),
  {
    autosaves,
    clock,
    notices,
    relistVault,
    noteWritten,
    linkFiles,
    filesProvisional,
    checkOnComingBack,
    openNotes,
    leftNotes,
    tasks,
    recorder,
    openInUse,
    imageStore,
    toWebp,
    embeddedNotes,
  }: VaultServices,
): OpenNote => {
  /** Where the note's file is: where it was opened, until Kushi moves it (`OpenNote.movedTo`). */
  let path = openedAt;
  const opened =
    file === undefined
      ? { text: newNote.start, saved: notWritten(path) }
      : openForEditing(path, file);
  // Changes the note was closed with, not written: the note starts from them and writes them.
  const taken = openNotes.takeUnwritten(path);
  taken?.release();
  // Another program may have made the note since, just as it was written here.
  const handed = taken?.text === opened.text ? undefined : taken;
  /** What a note not made yet started with, as its changes began: as long as it has only that, it is not made. */
  let start = handed?.start ?? opened.text;
  const openedText = handed?.text ?? opened.text;
  const content = createNoteContent(openedText, leftNotes.histories.take(path, openedText));
  /** What shows it, the last one added last. */
  const shown: InPane[] = [];
  /** How it was to be made in the pane that showed it last, for what is asked once none does. */
  let lastNewNote = newNote;
  /** Panes about to show it. */
  let expected = 0;
  /** How the next one begins (`OpenNote.nextBeginsAs`). */
  let beginning: Beginning | undefined;
  let saved = handed?.saved ?? opened.saved;
  /** The note's file is known to be `now`. */
  const savedNow = (now: SavedNote) => {
    saved = now;
    tasks.noteSaved(path, now.text);
  };
  if (file !== undefined) savedNow(saved);
  let followingTasks = tasks.follow(content);
  /**
   * The text a move's link rewrites made of the note with nothing else not
   * yet written: saving it is no modification (修改) for the app to note.
   */
  let relinked: string | undefined;
  /** Whether the changes are over the size limit, as far as is known: the last write said so. */
  let overLimit = handed !== undefined && file !== undefined;
  /** The changes kept for when the note opens again, once closed over the limit or before it was made. */
  let kept: Unwritten | undefined;
  let whereabouts: Whereabouts = newNote === undefined ? "there" : "notMade";
  /** Writes wait while the file moves (`OpenNote.hold`). */
  let holding = false;
  /** The text when the last pane went; until then it is the content's. */
  let closedWith: string | undefined;
  const textNow = () => closedWith ?? content.text();
  /** The pane that said last where the note was left, for as long as others leave it in the same step. */
  let leftBy: PaneOfNote | undefined;

  const linesNow = () => content.note().lines.map((line) => line.text);

  /** Keeps where the note is in `it`, and what is folded there, as where it is left, unless a pane used after that one has it, or had it a moment ago. */
  const keepPlace = (it: InPane) => {
    // Deleted, or let go of, or a day nothing was written on: there is nothing to come back to.
    if (whereabouts === "dropped") return;
    if (whereabouts === "notMade" && content.text() === start) return;
    const others = [...shown.map(({ pane }) => pane), ...(leftBy === undefined ? [] : [leftBy])];
    if (others.some((other) => other.usedAfter(it.pane.id))) return;
    leftBy = it.pane;
    queueMicrotask(() => {
      leftBy = undefined;
    });
    const { place, scrolled } = it.inSight();
    const top = place && { position: place.position, below: place.below };
    const { focus } = it.view.state().selection;
    leftNotes.left(path, { caret: focus, scrolled, ...(top && { top }) }, linesNow());
    leftNotes.folds.left(path, keptFoldsOf(it.view.folds()));
  };
  /** The page may be about to go for good. */
  const keepPlaceNow = () => {
    for (const it of shown) keepPlace(it);
  };
  const onHidden = () => {
    if (document.visibilityState === "hidden") keepPlaceNow();
  };

  /** Has every pane show `text`, a version not typed here, each caret staying with its text, and what is folded. */
  const showInstead = (text: string) => {
    followingTasks.stop();
    content.replaceAll(text);
    followingTasks = tasks.follow(content);
    openNotes.changed();
  };

  const failed = (why?: string) => {
    // Opened again, it has the changes: what comes of them is said there.
    if (whereabouts === "dropped") return true;
    showSaveFailed(notices, path, () => void tracked.flush(), why);
    return false;
  };

  /**
   * Closed over the limit, the changes wait for the note to open again, to
   * be cut down there. Closed before the note was made, what was written
   * waits too: there is no file to find it missing from.
   */
  const keepForNextTime = () => {
    if (closedWith === undefined || kept !== undefined) return;
    const waits =
      whereabouts === "notMade" ? closedWith !== start : whereabouts === "there" && overLimit;
    if (!waits) return;
    const release = () => {
      // They are written there, also when this is trying to.
      whereabouts = "dropped";
      tracked.drop();
    };
    kept = {
      text: closedWith,
      saved,
      ...(whereabouts === "notMade" ? { start } : {}),
      release,
    };
    openNotes.keepUnwritten(path, kept);
  };
  const forgetKept = () => {
    if (kept !== undefined) openNotes.forgetUnwritten(path, kept);
  };

  /** Over the vault's size limit: tried again with the next change. */
  const tooLarge = ({ limit }: NoteTooLarge) => {
    overLimit = true;
    // Closed before a write was tried, the last one says so.
    keepForNextTime();
    showTooLarge(notices, path, limit, goThere);
    return false;
  };

  /** Goes to a pane that shows it, the one in use rather than another; with none, the one in use opens it. */
  const goThere = () => {
    const pane = (shown.find((it) => it.pane.inUse()) ?? shown.at(-1))?.pane;
    if (pane !== undefined) pane.use();
    else if (whereabouts === "notMade" && lastNewNote !== undefined) {
      openInUse({ kind: "day", day: lastNewNote.day });
    } else openInUse({ kind: "file", path });
  };

  /** Whether the notice that the file is gone offers 存回原處. */
  let offersPutBack = false;

  /** Says the file is gone; 存回原處 only when there are changes to put back. */
  const sayGone = (withChanges: boolean) => {
    offersPutBack = withChanges;
    showGone(notices, path, {
      putBack: offersPutBack
        ? () => {
            notices.dismiss(goneKey(path));
            whereabouts = "puttingBack";
            void tracked.flush();
          }
        : undefined,
      drop: () => {
        notices.dismiss(goneKey(path));
        whereabouts = "dropped";
        tracked.drop();
        // Nobody is to come upon it any more.
        removeOpenNote();
        for (const { pane } of [...shown]) pane.leave();
      },
    });
  };

  /** The file is not at its path any more: wait for the person to choose. */
  const gone = (withChanges: boolean) => {
    whereabouts = "gone";
    openNotes.changed();
    notices.dismiss(saveFailedKey(path));
    sayGone(withChanges);
    return false;
  };

  /**
   * Coming back to Kushi: reads the file again and decides on what is true
   * once the read is done, not before, as a save may have ended meanwhile.
   * A word being composed is let end first: nothing takes its line from it.
   */
  const checkFile = async (): Promise<void> => {
    if (whereabouts !== "there") return;
    const read = await vault.readNote(path);
    if (content.composing()) {
      await content.composed();
      return checkFile();
    }
    if (whereabouts !== "there" || closedWith !== undefined) return;
    match(read, {
      Ok: ({ value }) => {
        if (sameVersion(value.version, saved.version)) return;
        const now = openForEditing(path, value);
        // Most likely what Kushi itself just wrote: nothing to show.
        if (now.text === content.text()) {
          savedNow(now.saved);
          return;
        }
        // The next save finds the change and keeps both.
        if (autosave.pending()) return;
        savedNow(now.saved);
        showInstead(now.text);
      },
      Err: ({ error }) =>
        match(error, {
          FileNotFound: () => void gone(autosave.pending()),
          // Not readable now: the next save or coming back tries again.
          NotUtf8: () => undefined,
          VaultAccessFailed: () => undefined,
        }),
    });
  };

  /**
   * Both versions are kept: show the outside one, and say where Kushi's
   * went. A word being composed is let end first, and goes there too;
   * what is typed already does not wait for it.
   */
  const keptBoth = async (outside: SavedNote, copy: SavedNote): Promise<boolean> => {
    const caughtUp = await catchUpCopy(vault, copy, textNow, { clock, recorder, copyMark });
    return match(caughtUp, {
      Ok: async ({ value: inCopy }) => {
        if (content.composing()) {
          await content.composed();
          return keptBoth(outside, inCopy);
        }
        tasks.keptInCopy(path, inCopy.path);
        savedNow(outside);
        if (closedWith === undefined) showInstead(outside.text);
        else closedWith = outside.text;
        relistVault();
        showKeptBoth(notices, path, inCopy.path);
        return true;
      },
      Err: async () => failed(),
    });
  };

  /** Writes the text to the file, or puts the file back (存回原處). */
  const write = async (puttingBack: boolean): Promise<boolean> => {
    const save = recordingSave(recorder, puttingBack ? restoreNote : saveNote, puttingBack);
    const text = textNow();
    // Publishing (發布) sets properties of a note while it is typed in.
    const merge: NoteMerger = async (texts) =>
      mergeByProperties(texts.outside, texts.text, texts.base) ?? tasks.merge(texts);
    return match(await save(vault, saved, text, { at: clock.now(), copyMark }, merge), {
      Ok: ({ value }) => {
        notices.dismiss(saveFailedKey(path));
        overLimit = false;
        forgetKept();
        if (puttingBack) {
          whereabouts = "there";
          relistVault();
        }
        return match(value, {
          Saved: ({ saved: now, modifiedAt }) => {
            // The same when there was nothing to write.
            if (now !== saved) {
              // Whether rewritten links alone change the modification time is the vault's to say.
              if (now.text === relinked) relistVault();
              else noteWritten(path, now.version, modifiedAt);
              relinked = undefined;
            }
            savedNow(now);
            return true;
          },
          Merged: async ({ saved: now, modifiedAt }) => {
            noteWritten(path, now.version, modifiedAt);
            await content.composed();
            // Typed in meanwhile: that is merged in its turn, as written from what was sent now.
            if (textNow() !== text) {
              saved = { ...saved, text };
              return write(false);
            }
            savedNow(now);
            if (closedWith === undefined) showInstead(now.text);
            else closedWith = now.text;
            return true;
          },
          KeptBoth: ({ saved: outside, copy }) => keptBoth(outside, copy),
        });
      },
      Err: ({ error }) =>
        match(error, {
          FileNotFound: () => {
            relistVault();
            return gone(true);
          },
          NoteTooLarge: tooLarge,
          VaultAccessFailed: () => failed(),
        }),
    });
  };

  /** The note not made yet goes to `to`: another place was chosen, or it was made there meanwhile. */
  const makeAt = (to: NotePath) => {
    if (to === path) return;
    notices.dismiss(saveFailedKey(path));
    forgetKept();
    moveTo(to);
    if (kept === undefined) return;
    // Opened again, it writes to where it goes now.
    kept = { ...kept, saved };
    openNotes.keepUnwritten(path, kept);
  };

  /** Whether the vault is making the note: what is found there may be what was written here. */
  let making = false;

  /** Makes the note, once there is more to write in it than it started with. */
  const make = async (): Promise<boolean> => {
    /** Whether there is nothing to make after all: all that was written taken back, or it is open again. */
    const nothing = () => {
      if (whereabouts === "notMade" && textNow() !== start) return false;
      notices.dismiss(saveFailedKey(path));
      return true;
    };
    if (nothing()) {
      if (!content.composing()) tellDays(({ blankAgain }) => blankAgain());
      return true;
    }
    const day = lastNewNote ?? panic("a note not made that cannot be");
    const where = await day.place();
    if (nothing()) return true;
    if (where._tag === "Nowhere") return failed(where.why);
    makeAt(where.path);
    const save = recordingSave(recorder, makeNote);
    making = true;
    const result = await save(vault, saved, textNow(), { at: clock.now(), copyMark });
    making = false;
    return match(result, {
      Ok: ({ value }) => {
        notices.dismiss(saveFailedKey(path));
        forgetKept();
        if (whereabouts === "notMade") whereabouts = "there";
        openNotes.changed();
        tellDays(({ made }) => made(path, false));
        return match(value, {
          Merged: () => panic("a note being made has nothing to merge with"),
          Saved: ({ saved: now, modifiedAt }) => {
            savedNow(now);
            overLimit = false;
            noteWritten(path, now.version, modifiedAt);
            relistVault();
            return true;
          },
          KeptBoth: ({ saved: outside, copy }) => keptBoth(outside, copy),
        });
      },
      Err: ({ error }) =>
        match(error, {
          FileNotFound: () => failed(),
          NoteTooLarge: tooLarge,
          VaultAccessFailed: () => failed(),
        }),
    });
  };

  const autosave = createAutosave({
    clock,
    write: async (): Promise<boolean> => {
      // Still pending: written once the move is over, at the path it moved to.
      if (holding) return false;
      switch (whereabouts) {
        case "notMade":
          return make();
        case "there":
          return write(false);
        case "puttingBack":
          return write(true);
        // Not written until the person chooses; with changes now, 存回原處 is a choice.
        case "gone":
          if (!offersPutBack) sayGone(true);
          return false;
        // Nothing left to write: the changes were let go.
        case "dropped":
          return true;
        default:
          return unreachable(whereabouts);
      }
    },
  });
  const tracked = autosaves.track(autosave);
  const unsubscribe = content.onTextChange(() => {
    autosave.changed();
    openNotes.changed();
  });
  if (handed !== undefined) {
    autosave.changed();
    void tracked.flush();
  }
  const stopChecking = checkOnComingBack(checkFile);
  window.addEventListener("pagehide", keepPlaceNow);
  document.addEventListener("visibilitychange", onHidden);
  // Through the content, an edit from outside is saved like typing, with what is not yet written.
  const thisNote: OpenNote = {
    text: content.text,
    rewriteLinks: (replacementsFor) => {
      const onlyRelinks = content.text() === (relinked ?? saved.text);
      content.replace(replacementsFor);
      if (onlyRelinks) relinked = content.text();
    },
    addOutsideStep: content.addOutsideStep,
    note: content.note,
    removeImage: content.removeImage,
    putImageBack: content.putImageBack,
    title: () => noteTitleIn(content.note()),
    editTitle: content.editTitle,
    hold: async () => {
      holding = true;
      await tracked.flush();
      return () => {
        holding = false;
        void tracked.flush();
      };
    },
    movedTo: (to) => moveTo(to),
    pending: autosave.pending,
    deleted: () => {
      whereabouts = "dropped";
      tracked.drop();
      // A note made there again is another one.
      removeOpenNote();
      const focused = document.activeElement;
      // Until another page takes their place, they take no more text: that would be lost.
      for (const { host } of shown.map(({ pane }) => pane)) {
        host.inert = true;
        if (focused instanceof HTMLElement && host.contains(focused)) focused.blur();
      }
      notices.dismiss(goneKey(path));
      notices.dismiss(saveFailedKey(path));
    },
    isMade: () => whereabouts !== "notMade",
    isGone: () => whereabouts === "gone",
    toBeMadeFor: () => (whereabouts === "notMade" ? lastNewNote?.day : undefined),
    composed: content.composed,
    wasRead: ({ version }) => {
      if (!sameVersion(version, saved.version)) void checkFile();
    },
    keepOpen: () => {
      expected += 1;
      let waits = true;
      return () => {
        if (!waits) return;
        waits = false;
        expected -= 1;
        closeIfLeft();
      };
    },
    showIn: (pane) => showIn(pane),
    inPane: (id) => {
      const it = shown.find(({ pane }) => (id === undefined ? pane.inUse() : pane.id === id));
      return it && inPane(it.pane, it.view);
    },
    nextBeginsAs: (id) => {
      const from = shown.find(({ pane }) => pane.id === id);
      if (from === undefined) return () => undefined;
      const begins: Beginning = {
        as: id,
        ...from.inSight(),
        folds: from.view.folds(),
        selection: from.view.state().selection,
      };
      beginning = begins;
      return () => {
        if (beginning === begins) beginning = undefined;
      };
    },
  };
  let removeOpenNote = openNotes.add(path, thisNote);
  const moveTo = (to: NotePath) => {
    removeOpenNote();
    // Left already, what is kept of it is under the path it had.
    if (closedWith !== undefined) leftNotes.moved(new Map([[path, to]]));
    path = to;
    // A move keeps the file's content and version: the next save writes there as usual.
    saved = { ...saved, path: to };
    if (closedWith === undefined) removeOpenNote = openNotes.add(to, thisNote);
  };

  /** Tells the panes that are at the day of the note, for as long as they have it so. */
  const tellDays = (tell: (day: NewNote) => void) => {
    for (const { pane } of [...shown]) if (pane.newNote !== undefined) tell(pane.newNote);
  };
  const isBlank = () => content.text() === start && !content.composing();
  /** Turns the blank note into the one found at `at` (`BlankNote.show`). */
  const showFound = async (at: NotePath): Promise<boolean> => {
    const read = await vault.readNote(at);
    if (closedWith !== undefined || whereabouts !== "notMade" || making || !isBlank()) return true;
    return match(read, {
      Ok: ({ value }) => {
        const found = openForEditing(at, value);
        notices.dismiss(saveFailedKey(path));
        moveTo(at);
        savedNow(found.saved);
        whereabouts = "there";
        showInstead(found.text);
        tellDays(({ made }) => made(at, true));
        return true;
      },
      Err: () => false,
    });
  };

  /** Closes the note once no pane shows it nor is about to. */
  const closeIfLeft = () => {
    if (shown.length > 0 || expected > 0 || closedWith !== undefined) return;
    removeOpenNote();
    stopChecking();
    window.removeEventListener("pagehide", keepPlaceNow);
    document.removeEventListener("visibilitychange", onHidden);
    // A title being typed is its task's now; it may also bring the line another.
    followingTasks.settle();
    unsubscribe();
    followingTasks.stop();
    closedWith = content.text();
    if (whereabouts !== "dropped") leftNotes.histories.keep(path, closedWith, content.history());
    keepForNextTime();
    void tracked.close();
  };

  const inPane = (pane: PaneOfNote, view: EditorView): NoteInPane => ({
    pane: pane.id,
    inUse: pane.inUse,
    chooseTask: () => (view.canChooseTask() ? view.chooseTask : undefined),
    folding: view.folding,
    outline: view.outline,
    showHeading: view.showHeading,
    counted: () => {
      const { note, selection } = view.state();
      const selected = !isCollapsed(selection) && showsSelection(view.element);
      return { ...(selected ? countSelected(note, selection) : countNote(note)), selected };
    },
    focus: view.focus,
    focusAtStart: () => {
      view.focus();
      view.select(caret(0, 0));
    },
  });

  /** Of the other panes that have the note, the one used last. */
  const anotherThan = (pane: PaneOfNote): InPane | undefined =>
    shown
      .filter((it) => it.pane.id !== pane.id)
      .toSorted((a, b) => (a.pane.usedAfter(b.pane.id) ? -1 : 1))[0];

  /** Where the note begins in `pane`, not split from another: where it is in the pane used last that has it, or else where it was left. */
  const beginningHere = (pane: PaneOfNote): (InSight & { selection: Selection }) | undefined => {
    const another = anotherThan(pane);
    if (another !== undefined) {
      const { selection } = another.view.state();
      return {
        ...another.inSight(),
        selection: { anchor: selection.focus, focus: selection.focus },
      };
    }
    const left = leftNotes.placeIn(path, linesNow());
    if (left === undefined) return undefined;
    const { line, column } = left.caret;
    return { place: left.top, scrolled: left.scrolled, selection: caret(line, column) };
  };

  /** What is folded as it begins there. */
  const foldsHere = (pane: PaneOfNote): NoteFolds => {
    const another = anotherThan(pane);
    const folded =
      another === undefined ? leftNotes.folds.of(path) : keptFoldsOf(another.view.folds());
    return openWithFolds(content.note(), folded);
  };

  const showIn = (pane: PaneOfNote): ShownNote => {
    const { host, newNote: day } = pane;
    // It is to start with something else by now: a template (範本) changed.
    if (day !== undefined && whereabouts === "notMade" && day.start !== start && isBlank()) {
      ({ start } = day);
      showInstead(start);
    }
    const begins = beginning?.as === pane.id ? undefined : beginning;
    // Not at once: React's strict mode shows it twice.
    if (begins !== undefined) {
      setTimeout(() => {
        if (beginning === begins) beginning = undefined;
      }, 0);
    }
    const comesTo = begins ?? beginningHere(pane);
    const links = createLinkOpener({
      files: linkFiles,
      provisional: filesProvisional,
      writer: () => path,
      open: (to, beside) => void openAfterComposing(to, beside),
      notices,
    });
    const taskLines = tasks.showIn(pane.questions);
    // The editor reads the images the note embeds from the vault, by path.
    const images = {
      files: {
        current: () => imageStore.withComing(linkFiles.current()),
        onChange: linkFiles.onChange,
      },
      // A move changes it.
      get notePath() {
        return path;
      },
      read: (image: NotePath) =>
        asImageRead(vault, imageStore.bytesOf(image) ?? vault.readBytes(image)),
      onRenamed: imageStore.onRenamed,
      onRetry: (retry: () => void) => onReachedAgain(vault, retry),
    };
    const view = mountEditor(host, content, {
      linkFiles,
      images,
      notes: embeddedIn({
        notes: embeddedNotes,
        files: linkFiles,
        images,
        provisional: filesProvisional,
        writer: () => path,
        open: (to, beside) => void openAfterComposing(to, beside),
        notices,
      }),
      onPasteImages: (files) => placing.paste(files),
      onUpFromTop: pane.focusNoteName,
      onOpenLink: links.open,
      typingArea: typingAreaAt(host),
      blankSpace: {
        page: host.closest<HTMLElement>("main") ?? host,
        hasSides: () => !inPhoneLayout(),
      },
      tasks: taskLines.forEditor,
      foldsSections: true,
      folds: begins?.folds ?? foldsHere(pane),
      ...(comesTo === undefined ? {} : { selection: comesTo.selection }),
      ...devEditorOptions,
    });
    const placing = placeImages({
      view,
      host,
      note: { path: () => path, content, keepOpen: thisNote.keepOpen, isGone: thisNote.isGone },
      store: imageStore,
      toWebp,
      files: linkFiles,
      clock,
      notices,
      use: pane.use,
    });
    const sight = watchSight(host, view, comesTo);
    const it: InPane = { pane, view, inSight: sight.now };
    shown.push(it);
    lastNewNote = pane.newNote ?? lastNewNote;
    const hideInDev = showInDev(view);
    const stopFollowing = taskLines.follow(view);

    /**
     * Opens the note at `to`. Opening a link leaves the focus in the editor, so
     * a composition may still be in progress; its text is only in the note's
     * once it ends, which losing the focus makes it do.
     */
    const openAfterComposing = async (to: NotePath, beside: boolean) => {
      if (view.composing()) {
        view.element.blur();
        await view.settled();
      }
      if (shown.includes(it)) pane.open(to, beside);
    };
    /** Given up, a composition leaves no change of the text to tell of it. */
    const onCompositionEnd = () =>
      void view.settled().then(() => {
        if (shown.includes(it) && whereabouts === "notMade" && isBlank()) day?.blankAgain();
      });
    if (day !== undefined) {
      host.addEventListener("compositionend", onCompositionEnd);
      day.opened({ start, isBlank, show: showFound });
      // Made since, in another pane that is at the day too.
      if (whereabouts !== "notMade") day.made(path, false);
    } else if (whereabouts === "notMade") {
      // Its file is there, though: made by another program while the day was open in a pane.
      void showFound(path);
    }
    openNotes.shown(path);
    openNotes.changed();
    return {
      view,
      focus: view.focus,
      leaving: sight.leaving,
      close: () => {
        host.removeEventListener("compositionend", onCompositionEnd);
        day?.opened(undefined);
        placing.close();
        links.close();
        hideInDev();
        // What is composed is typed: it goes nowhere but in the note.
        view.endComposition();
        shown.splice(shown.indexOf(it), 1);
        keepPlace(it);
        sight.stop();
        // Before the editor goes, which had the line being typed on.
        closeIfLeft();
        view.destroy();
        stopFollowing();
      },
    };
  };
  return thisNote;
};
