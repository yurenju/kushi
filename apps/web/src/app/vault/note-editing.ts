/**
 * Editing a note and saving it: the editor on the note's file, when it is
 * written, and what comes of a file changed, gone or too large meanwhile.
 */
import {
  nameOf,
  type NoteFile,
  type NotePath,
  type NoteTooLarge,
  sameVersion,
  type Vault,
  withoutNoteExtension,
  type FileVersion,
} from "@kushi/core/core/vault/index.ts";
import {
  type AutosaveGroup,
  type Clock,
  createAutosave,
  makeNote,
  notWritten,
  openForEditing,
  restoreNote,
  type SavedNote,
  type SaveError,
  saveNote,
} from "@kushi/core/core/saving/index.ts";
import {
  caret,
  changeBetween,
  type NoteText,
  type Position,
} from "@kushi/core/editor/core/index.ts";
import {
  type EditorOptions,
  type EditorView,
  type LinkFiles,
  mountEditor,
} from "../../editor/view/index.ts";
import { type AsyncResult, match, ok, panic, unreachable } from "@kushi/core/lib/result/index.ts";
import type { Notices } from "../notice/notices.ts";
import { typingArea } from "../shell/typing-area.ts";
import { sizeLabel } from "@kushi/core/sync/index.ts";
import type { Recorder } from "@kushi/core/sync/diagnostics/index.ts";
import type { ComingBackCheck } from "./coming-back.ts";
import type { TasksOfNote } from "../tasks/note-tasks.ts";
import { asImageRead } from "./image-source.ts";
import { createLinkOpener } from "./link-opener.ts";
import { onReachedAgain } from "./note-reads.ts";
import type { OpenNote, OpenNotes, Unwritten } from "./open-notes.ts";
import { recordingSave } from "./recording.ts";

type DevEditorModule = typeof import("../dev-editor.ts");

/**
 * The tools dev builds give agents and developers (dev-editor.ts), loaded
 * on the side; production builds neither load nor bundle them, which
 * `scripts/verify-dist.ts` checks.
 */
const devEditorModule: Promise<DevEditorModule> | undefined = import.meta.env.DEV
  ? import("../dev-editor.ts")
  : undefined;
/** The dev tools once loaded: an input handled before then goes unchecked. */
let devEditor: DevEditorModule | undefined;
void devEditorModule?.then((loaded) => {
  devEditor = loaded;
});

/** Dev builds check the editor's screen against its model after each input and log what disagrees. */
const devEditorOptions: Pick<EditorOptions, "checkAfterInput"> = import.meta.env.DEV
  ? { checkAfterInput: (view, lines) => devEditor?.checkAfterInput(view, lines) }
  : {};

/**
 * Gives agents `view` as `kushiDevEditor` in dev builds, once the dev tools
 * are loaded; returns a function that takes it back, in that order.
 */
const showInDev = (view: EditorView): (() => void) => {
  if (devEditorModule === undefined) return () => undefined;
  const shown = devEditorModule.then((loaded) => loaded.showToAgents(view));
  return () => void shown.then((hide) => hide());
};

/** A note's name as notices say it: its file name without `.md`. */
const shownName = (path: NotePath): string => withoutNoteExtension(nameOf(path));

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
  /** Leaves the open note for the main area's 「從左邊選一篇筆記。」. */
  readonly leave: () => void;
  /** Opens the note at `path`. */
  readonly open: (path: NotePath) => void;
  /** The notes open in an editor, and the changes kept for notes closed before they were written. */
  readonly openNotes: Pick<OpenNotes, "keepUnwritten" | "forgetUnwritten" | "takeUnwritten">;
  /** Adds the note's editor at `path` for edits from outside it; returns a function that removes it. */
  readonly addOpenNote: (path: NotePath, note: OpenNote) => () => void;
  /** The tasks the note's task lines are linked to. */
  readonly tasks: TasksOfNote;
  /** Focuses the note name above the editor: ↑ on the note's first row. Returns whether it did. */
  readonly focusNoteName: () => boolean;
  /** Where each save is recorded (診斷紀錄). */
  readonly recorder: Recorder;
};

/**
 * A note not made yet: a day with no daily note. Its file is made with the
 * first save that has something to write.
 */
export type NewNote = {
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
  /** The note is at `path` now, in the editor still open: made there, or `found` there by `BlankNote.show`. */
  readonly made: (path: NotePath, found: boolean) => void;
  /** Told once the editor is there, and with undefined once it goes. */
  readonly opened: (blank: BlankNote | undefined) => void;
  /** The editor has only what it started with again, and nothing being composed: what was written is taken back. */
  readonly blankAgain: () => void;
  /** Opens the note not made yet again, to change what was written. */
  readonly openAgain: () => void;
};

/** The editor of a note not made yet, as long as it is blank: nothing in it but what it started with. */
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

const saveFailedKey = (path: NotePath) => `save-failed:${path}`;

/** Says the note was not written, and `why` when that is known, until a later try (`retry`, 再試一次) writes it. */
const showSaveFailed = (notices: Notices, path: NotePath, retry: () => void, why = "") =>
  notices.show({
    key: saveFailedKey(path),
    tone: "danger",
    text: `「${shownName(path)}」沒有存進去。${why}`,
    actions: [{ label: "再試一次", run: retry }],
  });

/**
 * Says the note is over the vault's size limit and was not written; the
 * next change that takes it under the limit writes it. There is no 再試一次:
 * trying again would fail the same way. Its name opens it (`open`), closed
 * too, so the changes can be cut down.
 */
const showTooLarge = (notices: Notices, path: NotePath, limit: number, open: () => void) =>
  notices.show({
    key: saveFailedKey(path),
    tone: "danger",
    note: { label: shownName(path), run: open },
    text: `超過 ${sizeLabel(limit)} 的上限，沒有存進去。刪掉一些內容就會再存。`,
  });

const goneKey = (path: NotePath) => `gone:${path}`;

/**
 * Says the note is no longer at its path, and asks whether to put it back
 * there (存回原處) or let the changes go (關閉). With no changes to keep
 * there is only 關閉: the file was most likely renamed or moved, and
 * putting it back would leave the note twice.
 */
const showGone = (
  notices: Notices,
  path: NotePath,
  choices: { readonly putBack: (() => void) | undefined; readonly drop: () => void },
) =>
  notices.show({
    key: goneKey(path),
    tone: "warn",
    text: `「${shownName(path)}」已經不在原來的位置，可能被刪除或移動了。`,
    actions: [
      ...(choices.putBack === undefined ? [] : [{ label: "存回原處", run: choices.putBack }]),
      { label: "關閉", run: choices.drop },
    ],
  });

/**
 * Where a note's file stands for its saving: `notMade` yet; `there`; `gone` (deleted or
 * moved outside Kushi), waiting for the person to choose; `puttingBack`,
 * chosen 存回原處; or `dropped`, chosen 關閉, so nothing is written again.
 */
type Whereabouts = "notMade" | "there" | "gone" | "puttingBack" | "dropped";

/**
 * The caret where `position` of `before` is in `note`, the same note changed
 * outside, or as near it as `note` has: on its line, moved with the lines
 * added or gone above it, or the last.
 */
const caretNear = (before: NoteText, note: NoteText, position: Position) => {
  const { from, removed, inserted } = changeBetween(before, note);
  const shift = position.line >= from + removed ? inserted - removed : 0;
  const line = Math.min(position.line + shift, note.lines.length - 1);
  const column = Math.min(position.column, note.lines[line]?.text.length ?? 0);
  return caret(line, column);
};

/** Says the note now has the outside version and where the editor's text went. */
const showKeptBoth = (notices: Notices, path: NotePath, copy: NotePath) =>
  notices.show({
    key: `kept-both:${path}`,
    tone: "info",
    text:
      `「${shownName(path)}」在別的地方被改過，已載入新的版本。` +
      `這裡的修改另存成「${shownName(copy)}」。`,
  });

/**
 * Writes into the conflict copy `copy` what `textNow` gives, again and again
 * until no text comes in during a write, so whoever swaps the editor right
 * after loses nothing typed. Resolves to the copy as last written.
 */
const catchUpCopy = async (
  vault: Vault,
  copy: SavedNote,
  textNow: () => string,
  { clock, recorder }: Pick<VaultServices, "clock" | "recorder">,
): AsyncResult<SavedNote, SaveError> => {
  const save = recordingSave(recorder, saveNote);
  let inCopy = copy;
  while (textNow() !== inCopy.text) {
    const updated = await save(vault, inCopy, textNow(), clock.now());
    if (updated._tag === "Err") return updated;
    // The copy changed outside too: what was typed is in a copy of it now.
    inCopy = match(updated.value, {
      Saved: ({ saved }) => saved,
      Merged: ({ saved }) => saved,
      KeptBoth: ({ copy: next }) => next,
    });
  }
  return ok(inCopy);
};

/**
 * Mounts the editor on `file` inside `host` and saves what is typed back to
 * it: about a second after typing stops, and at once when the editor goes
 * (another note opens). Returns a function that does the latter.
 *
 * A file changed outside Kushi gets the editor's text saved as a conflict
 * copy, and the editor shows the outside version; where one of the two only
 * followed the note's tasks, it shows both changes merged. A write that fails leaves
 * the change in the editor and a notice up until a later try (the next
 * change, 再試一次) writes it, even once the note is closed. A file deleted
 * or moved outside Kushi is not written again until the person chooses:
 * put it back where it was (存回原處), or let the changes go (關閉).
 *
 * A note not made yet (`newNote` in place of `file`) starts with `start` and
 * is made by the first save with anything else to write; the editor goes on as it
 * is. Closed before that worked, what was written is there when it is
 * opened again.
 *
 * Coming back to Kushi reads the file again: a new version replaces the
 * editor's text when it has no changes not yet written (with changes, the
 * next save keeps both), and a file that is gone says so at once.
 */
export const editAndSave = (
  host: HTMLElement,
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
    leave,
    open,
    openNotes,
    addOpenNote,
    tasks,
    focusNoteName,
    recorder,
  }: VaultServices,
): (() => void) => {
  /** Where the note's file is: where it was opened, until Kushi moves it (`OpenNote.movedTo`). */
  let path = openedAt;
  const opened =
    file === undefined
      ? { text: newNote.start, saved: notWritten(path) }
      : openForEditing(path, file);
  const links = createLinkOpener({
    files: linkFiles,
    provisional: filesProvisional,
    writer: () => path,
    open: (to) => void openAfterComposing(to),
    notices,
  });
  // The editor reads the images the note embeds from the vault, by path.
  const editorOptions = () => ({
    linkFiles,
    images: {
      files: linkFiles,
      notePath: path,
      read: (image: NotePath) => asImageRead(vault, vault.readBytes(image)),
      onRetry: (retry: () => void) => onReachedAgain(vault, retry),
    },
    onUpFromTop: focusNoteName,
    onOpenLink: links.open,
    typingArea,
    tasks: tasks.forEditor,
    ...devEditorOptions,
  });
  // Changes the note was closed with, not written: the editor starts from them and writes them.
  const taken = openNotes.takeUnwritten(path);
  taken?.release();
  // Another program may have made the note since, just as it was written here.
  const handed = taken?.text === opened.text ? undefined : taken;
  /** What a note not made yet started with, in the editor its changes began in: as long as it has only that, it is not made. */
  const start = handed?.start ?? opened.text;
  let view = mountEditor(host, handed?.text ?? opened.text, editorOptions());
  let hideInDev = showInDev(view);
  let saved = handed?.saved ?? opened.saved;
  /** The note's file is known to be `now`. */
  const savedNow = (now: SavedNote) => {
    saved = now;
    tasks.noteSaved(path, now.text);
  };
  if (file !== undefined) savedNow(saved);
  let followingTasks = tasks.follow(view);
  /**
   * The text a move's link rewrites made of the note with nothing else not
   * yet written: saving it is no modification (修改) for the app to note.
   */
  let relinked: string | undefined;
  /** Whether the changes are over the size limit, as far as is known: the last write said so. */
  let overLimit = handed !== undefined && file !== undefined;
  /** The changes kept for the next editor on the note, once closed over the limit or before it was made. */
  let kept: Unwritten | undefined;
  let whereabouts: Whereabouts = newNote === undefined ? "there" : "notMade";
  /** Writes wait while the file moves (`OpenNote.hold`). */
  let holding = false;
  /** The editor's text when it went; until then the editor has it. */
  let closedWith: string | undefined;
  const textNow = () => closedWith ?? view.text();

  /**
   * Opens the note at `to`. Opening a link leaves the focus in the editor, so
   * a composition may still be in progress; its text is only in the editor's
   * once it ends, which losing the focus makes it do.
   */
  const openAfterComposing = async (to: NotePath) => {
    if (view.composing()) {
      view.element.blur();
      await view.settled();
    }
    if (closedWith === undefined) open(to);
  };

  /** Shows `text` in a new editor in place of the old one, keeping focus there, the caret's line and what is folded. */
  const showInstead = (text: string) => {
    const focused = view.element.contains(document.activeElement);
    const { focus } = view.state().selection;
    const folds = view.folds();
    unsubscribe();
    hideInDev();
    followingTasks.stop();
    view.destroy();
    view = mountEditor(host, text, { ...editorOptions(), folds });
    hideInDev = showInDev(view);
    followingTasks = tasks.follow(view);
    unsubscribe = view.onTextChange(autosave.changed);
    if (!focused) return;
    view.focus();
    view.select(caretNear(folds.note, view.state().note, focus));
  };

  const failed = (why?: string) => {
    // The next editor has the changes: what comes of them is its to say.
    if (whereabouts === "dropped") return true;
    showSaveFailed(notices, path, () => void tracked.flush(), why);
    return false;
  };

  /**
   * Closed over the limit, the changes wait for the note to open again, to
   * be cut down there. Closed before the note was made, what was written
   * waits too: there is no file to find it missing from.
   */
  const keepForNextEditor = () => {
    if (closedWith === undefined || kept !== undefined) return;
    const waits =
      whereabouts === "notMade" ? closedWith !== start : whereabouts === "there" && overLimit;
    if (!waits) return;
    const release = () => {
      // The next editor writes them, also when this one is trying to.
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
    keepForNextEditor();
    showTooLarge(notices, path, limit, () =>
      whereabouts === "notMade" ? newNote?.openAgain() : open(path),
    );
    return false;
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
        if (closedWith === undefined) leave();
      },
    });
  };

  /** The file is not at its path any more: wait for the person to choose. */
  const gone = (withChanges: boolean) => {
    whereabouts = "gone";
    notices.dismiss(saveFailedKey(path));
    sayGone(withChanges);
    return false;
  };

  /**
   * Coming back to Kushi: reads the file again and decides on what is true
   * once the read is done, not before, as a save may have ended meanwhile.
   */
  const checkFile = async () => {
    if (whereabouts !== "there") return;
    const read = await vault.readNote(path);
    if (whereabouts !== "there" || closedWith !== undefined) return;
    match(read, {
      Ok: ({ value }) => {
        if (sameVersion(value.version, saved.version)) return;
        const now = openForEditing(path, value);
        // Most likely what Kushi itself just wrote: nothing to show.
        if (now.text === view.text()) {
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
    const caughtUp = await catchUpCopy(vault, copy, textNow, { clock, recorder });
    return match(caughtUp, {
      Ok: async ({ value: inCopy }) => {
        if (closedWith === undefined && view.composing()) {
          await view.settled();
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

  /** Writes the editor's text to the file, or puts the file back (存回原處). */
  const write = async (puttingBack: boolean): Promise<boolean> => {
    const save = recordingSave(recorder, puttingBack ? restoreNote : saveNote, puttingBack);
    const text = textNow();
    return match(await save(vault, saved, text, clock.now(), tasks.merge), {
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
            if (closedWith === undefined && view.composing()) await view.settled();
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
    // The next editor writes to where it goes now.
    kept = { ...kept, saved };
    openNotes.keepUnwritten(path, kept);
  };

  /** Whether the vault is making the note: what is found there may be what was written here. */
  let making = false;

  /** Makes the note, once there is more to write in it than it started with. */
  const make = async ({ place, made, blankAgain }: NewNote): Promise<boolean> => {
    /** Whether there is nothing to make after all: all that was written taken back, or the next editor has it. */
    const nothing = () => {
      if (whereabouts === "notMade" && textNow() !== start) return false;
      notices.dismiss(saveFailedKey(path));
      return true;
    };
    if (nothing()) {
      if (closedWith === undefined && !view.composing()) blankAgain();
      return true;
    }
    const where = await place();
    if (nothing()) return true;
    if (where._tag === "Nowhere") return failed(where.why);
    makeAt(where.path);
    const save = recordingSave(recorder, makeNote);
    making = true;
    const result = await save(vault, saved, textNow(), clock.now());
    making = false;
    return match(result, {
      Ok: ({ value }) => {
        notices.dismiss(saveFailedKey(path));
        forgetKept();
        if (whereabouts === "notMade") whereabouts = "there";
        if (closedWith === undefined) made(path, false);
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
          return make(newNote ?? panic("a note not made that cannot be"));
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
  let unsubscribe = view.onTextChange(autosave.changed);
  if (handed !== undefined) {
    autosave.changed();
    void tracked.flush();
  }
  const stopChecking = checkOnComingBack(checkFile);
  // Through the editor, an edit from outside is saved like typing, with what is not yet written.
  const thisNote: OpenNote = {
    text: () => view.text(),
    rewriteLinks: (replacementsFor) => {
      const onlyRelinks = view.text() === (relinked ?? saved.text);
      view.replace(replacementsFor);
      if (onlyRelinks) relinked = view.text();
    },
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
      // Until another page takes its place, it takes no more text: that would be lost.
      host.inert = true;
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && host.contains(focused)) focused.blur();
      notices.dismiss(goneKey(path));
      notices.dismiss(saveFailedKey(path));
    },
    chooseTask: () => (view.canChooseTask() ? view.chooseTask : undefined),
    focusAtStart: () => {
      view.focus();
      view.select(caret(0, 0));
    },
  };
  let removeOpenNote = addOpenNote(path, thisNote);
  const moveTo = (to: NotePath) => {
    removeOpenNote();
    path = to;
    // A move keeps the file's content and version: the next save writes there as usual.
    saved = { ...saved, path: to };
    if (closedWith === undefined) removeOpenNote = addOpenNote(to, thisNote);
  };
  const isBlank = () => view.text() === start && !view.composing();
  newNote?.opened({
    start,
    isBlank,
    show: async (at) => {
      const read = await vault.readNote(at);
      if (closedWith !== undefined || whereabouts !== "notMade" || making || !isBlank())
        return true;
      return match(read, {
        Ok: ({ value }) => {
          const found = openForEditing(at, value);
          notices.dismiss(saveFailedKey(path));
          moveTo(at);
          savedNow(found.saved);
          whereabouts = "there";
          showInstead(found.text);
          newNote.made(at, true);
          return true;
        },
        Err: () => false,
      });
    },
  });
  /** Given up, a composition leaves no change of the text to tell of it. */
  const onCompositionEnd = () =>
    void view.settled().then(() => {
      if (closedWith === undefined && whereabouts === "notMade" && isBlank()) newNote?.blankAgain();
    });
  if (newNote !== undefined) host.addEventListener("compositionend", onCompositionEnd);

  return () => {
    host.removeEventListener("compositionend", onCompositionEnd);
    newNote?.opened(undefined);
    removeOpenNote();
    stopChecking();
    links.close();
    // A title being typed is its task's now; it may also bring the line another.
    followingTasks.settle();
    unsubscribe();
    hideInDev();
    followingTasks.stop();
    closedWith = view.text();
    view.destroy();
    keepForNextEditor();
    void tracked.close();
  };
};
