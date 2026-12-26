/**
 * An open canvas (白板) and its file: when what is changed on it is written,
 * and what comes of a file changed, gone, moved or too large meanwhile. It
 * goes by the same steps as a note does (note-editing.ts), over the state
 * machine's document in place of an editor's text.
 *
 * Every save sends the whole file, some hundred kilobytes for a large one,
 * so it is written seldom (`CANVAS_AUTOSAVE`), never during a drag nor twice
 * at once, and only then put into text; and Kushi's own save told of by the
 * server as a change is known by its version, with nothing read again.
 */
import {
  type CanvasDocument,
  type CanvasMove,
  documentAfterMove,
  documentText,
  isDragging,
  isWriting,
  movedToElsewhere,
  openDocument,
  vaultFileAt,
  type View,
} from "@kushi/core/core/canvas/index.ts";
import {
  type AutosaveGroup,
  CANVAS_AUTOSAVE,
  type Clock,
  createAutosave,
  openForEditing,
  restoreNote,
  type SavedNote,
  saveNote,
} from "@kushi/core/core/saving/index.ts";
import {
  type FileVersion,
  type NoteFile,
  type NotePath,
  sameVersion,
  type Vault,
} from "@kushi/core/core/vault/index.ts";
import {
  canvasMoveOf,
  linkReplacements,
  type MovePlan,
  type Replacement,
} from "@kushi/core/editor/core/index.ts";
import { encodeUtf8 } from "@kushi/core/lib/utf8/index.ts";
import { match, ok, panic, type Result, unreachable } from "@kushi/core/lib/result/index.ts";
import type { Recorder } from "@kushi/core/sync/diagnostics/index.ts";
import { exceededEditLimit, planMoveElsewhere, SIZE_LIMITS } from "@kushi/core/sync/index.ts";
import { remoteOf } from "../../adapters/remote-vault.ts";
import type { Notices } from "../notice/notices.ts";
import type { ComingBack } from "../vault/coming-back.ts";
import type { OpenCanvas, OpenNotes, Unwritten } from "../vault/open-notes.ts";
import { recordingSave } from "../vault/recording.ts";
import {
  catchUpCopy,
  goneKey,
  saveFailedKey,
  showGone,
  showKeptBoth,
  showSaveFailed,
  showTooLarge,
} from "../vault/saving-file.ts";
import type { VaultListing } from "../vault/vault-listing.ts";
import { onReadAgain } from "./canvas-files.ts";
import { type CanvasStore, createCanvasStore } from "./canvas-store.ts";
import { type CardWriting, createCardWriting } from "./card-writing.ts";
import { copyMark } from "../vault/file-names.ts";

/** What a canvas's saving uses of the open vault. */
export type CanvasServices = {
  readonly vault: Vault;
  readonly autosaves: AutosaveGroup;
  readonly clock: Clock;
  readonly notices: Notices;
  readonly comingBack: ComingBack;
  readonly recorder: Recorder;
  readonly openNotes: Pick<
    OpenNotes,
    "addCanvas" | "keepUnwritten" | "forgetUnwritten" | "takeUnwritten"
  >;
  /** The vault as last listed (`VaultListing`). */
  readonly listing: Pick<VaultListing, "files" | "provisional" | "subscribe" | "list">;
  /** The canvas at `path` was written as `version`, at `modifiedAt` when the vault said, or now. */
  readonly written: (path: NotePath, version: FileVersion, modifiedAt: number | undefined) => void;
  /** Leaves the canvas for the main area's 「從左邊選一篇筆記。」. */
  readonly leave: () => void;
  /** Opens the canvas at `path`. */
  readonly open: (path: NotePath) => void;
};

/** What there is to show of the canvas; the same object until it changes. */
type CanvasStatus = {
  /**
   * `gone`: no file is at its path, and nothing is left to put back there;
   * `unreadable`: what the file holds now is no canvas. Either way the
   * session holds none, so nothing can write what it was.
   */
  readonly shows: "canvas" | "gone" | "unreadable";
  /** The size limit its file is over, which makes it one only to look at. */
  readonly over: number | undefined;
};

export type CanvasSession = {
  readonly store: CanvasStore;
  /** Writing in its text cards. */
  readonly writing: CardWriting;
  /** Where its file is now, which a move changes. */
  readonly path: () => NotePath;
  readonly status: () => CanvasStatus;
  /** Calls `listener` when its status changes. Returns a function that unsubscribes. */
  readonly subscribe: (listener: () => void) => () => void;
  /** Whether it may be edited where it is shown: not in the phone layout. */
  readonly editable: (now: boolean) => void;
  /** Whether it has changes not yet written, or being written. */
  readonly unsaved: () => boolean;
  /** It is left: what is not written yet is, now. */
  readonly close: () => void;
};

/**
 * Where its file stands for the saving: `there`; `gone` (deleted or moved
 * outside Kushi) with changes not written, waiting for the person to choose;
 * `puttingBack`, chosen 存回原處; or `dropped`, chosen 關閉 or deleted in
 * Kushi, so nothing is written again.
 */
type Whereabouts = "there" | "gone" | "puttingBack" | "dropped";

/** Opens the canvas `file` read at `openedAt`, at the `place` the person last was on it; an error when it is no canvas. */
export const openCanvasFile = (
  openedAt: NotePath,
  file: NoteFile,
  place: View | undefined,
  services: CanvasServices,
): Result<CanvasSession, { readonly _tag: "NotACanvas" }> => {
  const opened = openForEditing(openedAt, file);
  // Changes it was closed with, too large to be written: they are cut down from here.
  const taken = services.openNotes.takeUnwritten(openedAt);
  taken?.release();
  const document = openDocument(taken?.text ?? opened.text);
  return document._tag === "Err"
    ? document
    : ok(
        sessionOf(
          document.value,
          taken?.saved ?? opened.saved,
          taken !== undefined,
          place,
          services,
        ),
      );
};

const sessionOf = (
  opened: CanvasDocument,
  savedAtFirst: SavedNote,
  /** Whether it has changes over the limit already. */
  handed: boolean,
  place: View | undefined,
  services: CanvasServices,
): CanvasSession => {
  const { vault, clock, notices, recorder, openNotes, listing } = services;
  const remote = remoteOf(vault);
  const relistVault = () => void listing.list();
  const store = createCanvasStore(opened, place);
  const writing = createCardWriting(store);
  /**
   * The document the state machine had last, which another in its place is a
   * change of; undefined while there is none (`holdNone`).
   */
  let known: CanvasDocument | undefined = opened;
  let saved = savedAtFirst;
  let whereabouts: Whereabouts = "there";
  /** Writes wait while the file moves (`OpenFile.hold`). */
  let holding = false;
  let closed = false;
  /** Whether the changes made here are over the size limit. */
  let overLimit = handed;
  let editableHere = false;
  /** The changes kept for the next time it is opened, once closed over the limit. */
  let kept: Unwritten | undefined;
  /** The text a move's rewrites made of it with nothing else not yet written: saving it is no modification (修改) to note. */
  let relinked: string | undefined;

  const limitOf = (text: string): number | undefined =>
    exceededEditLimit(saved.path, encodeUtf8(text), SIZE_LIMITS);

  const listeners = new Set<() => void>();
  let status: CanvasStatus = { shows: "canvas", over: limitOf(savedAtFirst.text) };
  const setStatus = (next: Partial<CanvasStatus>) => {
    const merged = { ...status, ...next };
    if (merged.shows === status.shows && merged.over === status.over) return;
    status = merged;
    allow();
    for (const listener of listeners) listener();
  };

  const allow = () => {
    const only = !editableHere || status.over !== undefined || whereabouts === "dropped";
    const none = only || known === undefined;
    // What is being composed is not lost with the editor.
    if (none) writing.settle();
    store.send({ type: "allow", allowed: none ? "none" : overLimit ? "less" : "all" });
  };

  let text = { of: opened, is: documentText(opened) };
  /** The canvas as its file would have it; nothing is put into text but to be written or compared. */
  const textNow = (): string => {
    // With none, there is nothing but what the file has.
    if (known === undefined) return saved.text;
    if (text.of !== known) text = { of: known, is: documentText(known) };
    return text.is;
  };

  /**
   * The file holds no canvas any more, and all here is written: what it was
   * is let go, with its steps. Kept, a rename of a note on it, an undo or a
   * save still to come would write it over what is there now.
   */
  const holdNone = (shows: "gone" | "unreadable") => {
    known = undefined;
    relinked = undefined;
    store.send({ type: "canvas", canvas: store.state().canvas });
    setStatus({ shows, over: undefined });
  };

  /** What the file holds now, by a change made elsewhere, is what is on screen from here on. */
  const showInstead = (now: SavedNote) => {
    saved = now;
    const read = openDocument(now.text);
    if (read._tag === "Err") {
      holdNone("unreadable");
      return;
    }
    known = read.value;
    text = { of: known, is: now.text };
    store.send({ type: "canvas", canvas: known.canvas, document: known });
    for (const move of movesToCome.splice(0)) stepsFollowRead(move);
    setStatus({ shows: "canvas", over: limitOf(now.text) });
  };

  /** Moves made elsewhere of files the canvas names or links to, until it is read again with where they went. */
  const movesToCome: CanvasMove[] = [];
  /**
   * What is undone puts nothing back by a path from before a move: at once
   * where the canvas itself names nothing that moved. Where it does, it is
   * read again for that, and until then what it was is what fits it; saved
   * meanwhile, the server makes the move in it (`rewroteLinks`).
   */
  const stepsFollow = (move: CanvasMove) => {
    if (known === undefined) return;
    if (documentAfterMove(known, move) === known) store.send({ type: "filesMoved", move });
    else movesToCome.push(move);
  };
  /**
   * The same once the canvas is read again. By then its links are as the move
   * left them, and are not looked at: one may well name another file that moved.
   */
  const stepsFollowRead = (move: CanvasMove) => {
    if (known === undefined) return;
    if (documentAfterMove(known, { ...move, linksIn: () => [] }) !== known) movesToCome.push(move);
    else store.send({ type: "filesMoved", move, stepsOnly: true });
  };
  const stopFollowing = remote?.watchMoves?.((from, to) => {
    const files = listing.files();
    const plan = planMoveElsewhere(files?.targets.map(({ path }) => path) ?? [], from, to);
    const { linksIn } = canvasMoveOf(plan, saved.path);
    stepsFollow({ fileTo: movedToElsewhere(from, to, files), linksIn });
  });

  /**
   * A file gone from the vault may have been moved by another program, which
   * tells nobody where to: what is undone would put it back by a stale path.
   */
  let filesBefore = listing.provisional() ? undefined : listing.files();
  const stopListening = listing.subscribe(() => {
    const [before, files] = [filesBefore, listing.files()];
    if (listing.provisional() || files === undefined) return;
    filesBefore = files;
    if (before === undefined || known === undefined) return;
    store.send({
      type: "filesGone",
      isGone: (file) =>
        vaultFileAt(files, file) === undefined &&
        vaultFileAt(before, file) !== undefined &&
        movesToCome.every(({ fileTo }) => fileTo(file) === undefined),
    });
  });

  const failed = () => {
    if (whereabouts === "dropped") return true;
    showSaveFailed(notices, saved.path, () => void tracked.flush());
    return false;
  };

  const keepForNext = () => {
    if (!closed || kept !== undefined || whereabouts !== "there" || !overLimit) return;
    if (known === undefined) return;
    kept = {
      text: textNow(),
      saved,
      release: () => {
        // The next one writes them, also when this one is trying to.
        whereabouts = "dropped";
        tracked.drop();
      },
    };
    openNotes.keepUnwritten(saved.path, kept);
  };
  const forgetKept = () => {
    if (kept !== undefined) openNotes.forgetUnwritten(saved.path, kept);
  };

  const setOverLimit = (now: boolean) => {
    if (overLimit === now) return;
    overLimit = now;
    allow();
  };

  /** Not written, for it is over `limit`: tried again with the next change, which can only make it smaller. */
  const tooLarge = (limit: number) => {
    setOverLimit(true);
    keepForNext();
    const { path } = saved;
    showTooLarge(notices, path, limit, () => services.open(path));
    return false;
  };

  /** Says the file is gone with changes not written, and asks what becomes of them. */
  const sayGone = () => {
    const { path } = saved;
    showGone(notices, path, {
      putBack: () => {
        notices.dismiss(goneKey(path));
        whereabouts = "puttingBack";
        void tracked.flush();
      },
      drop: () => {
        notices.dismiss(goneKey(path));
        whereabouts = "dropped";
        tracked.drop();
        allow();
        if (!closed) services.leave();
      },
    });
  };

  const keptBoth = async (outside: SavedNote, copy: SavedNote): Promise<boolean> => {
    const caughtUp = await catchUpCopy(vault, copy, textNow, { clock, recorder });
    if (caughtUp._tag === "Err") return failed();
    if (writing.composing()) {
      // A word being composed is let end first, and goes there too.
      await writing.composed();
      return keptBoth(outside, caughtUp.value);
    }
    showInstead(outside);
    // Undone here, what is in the copy now would come back into the canvas in pieces.
    store.send({ type: "forgetSteps" });
    setOverLimit(false);
    relistVault();
    showKeptBoth(notices, outside.path, caughtUp.value.path);
    return true;
  };

  const write = async (puttingBack: boolean): Promise<boolean> => {
    if (known === undefined) return true;
    const now = textNow();
    const limit = now === saved.text ? undefined : limitOf(now);
    if (limit !== undefined) return tooLarge(limit);
    const save = recordingSave(recorder, puttingBack ? restoreNote : saveNote, puttingBack);
    const { path } = saved;
    return match(await save(vault, saved, now, { at: clock.now(), copyMark }), {
      Ok: ({ value }) => {
        notices.dismiss(saveFailedKey(path));
        setOverLimit(false);
        forgetKept();
        if (puttingBack) {
          whereabouts = "there";
          relistVault();
        }
        return match(value, {
          Saved: ({ saved: written, modifiedAt }) => {
            if (written !== saved) {
              if (now === relinked) relistVault();
              else services.written(path, written.version, modifiedAt);
              relinked = undefined;
            }
            saved = written;
            // A rename made elsewhere is in the file now, but not in what is here.
            if (remote?.rewroteLinks?.(path, written.version) === true) checkLater = true;
            return true;
          },
          Merged: () => panic("nothing merges two versions of a canvas"),
          KeptBoth: ({ saved: outside, copy }) => keptBoth(outside, copy),
        });
      },
      Err: ({ error }) =>
        match(error, {
          FileNotFound: () => {
            relistVault();
            whereabouts = "gone";
            notices.dismiss(saveFailedKey(path));
            sayGone();
            return false;
          },
          NoteTooLarge: (large) => tooLarge(large.limit),
          VaultAccessFailed: () => failed(),
        }),
    });
  };

  const autosave = createAutosave({
    clock,
    ...CANVAS_AUTOSAVE,
    busy: () => isDragging(store.state().gesture),
    write: async (): Promise<boolean> => {
      // Still pending: written once the move is over, at the path it moved to.
      if (holding) return false;
      switch (whereabouts) {
        case "there":
        case "puttingBack": {
          const done = await write(whereabouts === "puttingBack");
          // Told of a change while there was one to write: now there is nothing in the way of reading it.
          if (done && checkLater) void autosave.settled().then(checkIfTold);
          return done;
        }
        // Not written until the person chooses.
        case "gone":
          return false;
        case "dropped":
          return true;
        default:
          return unreachable(whereabouts);
      }
    },
  });
  const tracked = services.autosaves.track(autosave);

  /** A change made elsewhere was told of while there were changes to write, or while the file moved. */
  let checkLater = false;
  /** How many times the file was looked at, and which of them is on screen: an answer older than that comes too late. */
  let asked = 0;
  let shown = 0;
  /**
   * The file may have changed: it is read again when its version is another
   * than the one last read or written here. With changes not yet written it
   * is left to the save, which finds the change and keeps both. While Kushi
   * moves the file, it is neither here nor there: it is looked at after that.
   */
  const check = async (): Promise<void> => {
    checkLater = false;
    asked += 1;
    const turn = asked;
    /** Whether what was asked no longer counts; `since`, what the file held then. */
    const late = (since: SavedNote): boolean => {
      if (closed || whereabouts !== "there" || turn < shown) return true;
      if (holding || autosave.pending()) checkLater = true;
      // Another text in the card would end the composition: it is looked at once that is over.
      else if (writing.composing()) {
        checkLater = true;
        void writing.composed().then(checkIfTold);
      }
      // Written meanwhile: whether that is still what the file holds is asked anew.
      else if (saved !== since) void check();
      else return false;
      return true;
    };
    const before = saved;
    if (late(before)) return;
    const version = await vault.readVersion(before.path);
    if (late(before)) return;
    const same = version._tag === "Ok" && sameVersion(version.value, before.version);
    const lacks = remote?.rewroteLinks?.(before.path, before.version) === true;
    if (same && !lacks && status.shows === "canvas") return;
    const read = await vault.readNote(before.path);
    if (late(before)) return;
    match(read, {
      Ok: ({ value }) => {
        shown = turn;
        const now = openForEditing(before.path, value).saved;
        // Most likely what Kushi itself wrote.
        if (now.text === before.text && status.shows === "canvas") saved = now;
        else {
          const writeOver = remote?.tookRewrites?.(now.path, now.version) ?? now.version;
          showInstead({ ...now, version: writeOver });
        }
      },
      Err: ({ error }) =>
        match(error, {
          FileNotFound: () => {
            shown = turn;
            holdNone("gone");
          },
          NotUtf8: () => {
            shown = turn;
            holdNone("unreadable");
          },
          // What is on screen stays while it cannot be read, as offline.
          VaultAccessFailed: () => undefined,
        }),
    });
  };
  const checkIfTold = () => {
    if (checkLater) void check();
  };
  const stopChecking = onReadAgain(vault, services.comingBack, check);

  /** The document last found over the size limit here. */
  let measured: CanvasDocument | undefined;
  /**
   * Cut down enough, all may be done again at once. What is typed is measured
   * when it is saved and when the writing ends: that takes the whole text of
   * a large canvas, too slow for each key.
   */
  const measure = () => {
    if (!overLimit || known === measured || isWriting(store.state())) return;
    measured = known;
    if (limitOf(textNow()) === undefined) setOverLimit(false);
  };
  const stopWatching = store.subscribe(() => {
    const now = store.state().editing?.document;
    if (now !== undefined && now !== known) {
      known = now;
      autosave.changed();
    }
    measure();
  });

  const openedCanvas: OpenCanvas = {
    filesMoved: (plan: MovePlan) => {
      if (known === undefined || whereabouts === "dropped" || status.over !== undefined) {
        return "NotHeld";
      }
      const { path } = saved;
      const move = canvasMoveOf(plan, path);
      const linksIn = (written: string): readonly Replacement[] =>
        linkReplacements(plan, path, written);
      const after = documentAfterMove(known, move);
      if (after === known) {
        // It names none of them, but what is undone may, and what is being composed.
        writing.filesMoved(linksIn, () => store.send({ type: "filesMoved", move }));
        return "Unchanged";
      }
      const isSaved = !autosave.pending();
      const isOver = limitOf(documentText(after)) !== undefined;
      // Longer names alone take it over the limit: nobody here changed anything to make smaller.
      if (isSaved && isOver) {
        movesToCome.push(move);
        return "NotHeld";
      }
      const onlyRelinks = isSaved || textNow() === relinked;
      writing.filesMoved(linksIn, () => store.send({ type: "filesMoved", move }));
      if (onlyRelinks) relinked = textNow();
      return isOver ? "TooLarge" : "Written";
    },
    readAgain: () => void check(),
    hold: async () => {
      holding = true;
      await tracked.flush();
      return () => {
        holding = false;
        void tracked.flush().then(checkIfTold);
      };
    },
    movedTo: (to) => {
      removeOpen();
      saved = { ...saved, path: to };
      if (!closed) removeOpen = openNotes.addCanvas(to, openedCanvas);
    },
    pending: autosave.pending,
    deleted: () => {
      whereabouts = "dropped";
      tracked.drop();
      allow();
      notices.dismiss(goneKey(saved.path));
      notices.dismiss(saveFailedKey(saved.path));
    },
  };
  let removeOpen = openNotes.addCanvas(saved.path, openedCanvas);
  if (handed) {
    autosave.changed();
    void tracked.flush();
  }

  return {
    store,
    writing,
    path: () => saved.path,
    status: () => status,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    editable: (now) => {
      editableHere = now;
      allow();
    },
    unsaved: autosave.pending,
    close: () => {
      if (closed) return;
      writing.finish();
      closed = true;
      removeOpen();
      stopChecking();
      stopWatching();
      stopFollowing?.();
      stopListening();
      keepForNext();
      void tracked.close();
    },
  };
};
