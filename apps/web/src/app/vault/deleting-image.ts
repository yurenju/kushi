/**
 * Deleting an image from a note (刪除圖片): it is taken out of the note, and
 * once that is saved, on the server as well where there is one, and nothing
 * is known to use the file any more (`findStillUsing`), the file goes to the
 * trash. Stopped anywhere before that, the file is there. Undoing it (復原),
 * from the notice or with Ctrl+Z in the note, goes the other way round: the
 * file comes back first, then the image in the note.
 */
import { useRouteContext } from "@tanstack/react-router";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import {
  type AlreadyExists,
  type GoneFromTrash,
  nfc,
  type NotePath,
  type ReadVersionError,
  retryingChangedOutside,
  type Vault,
} from "@kushi/core/core/vault/index.ts";
import type { EmbedPlace, NoteText, RemovalStep } from "@kushi/core/editor/core/index.ts";
import type { Message } from "@kushi/core/lib/i18n/index.ts";
import { gen, match, unreachable } from "@kushi/core/lib/result/index.ts";
import { failureOf, fileAt } from "@kushi/core/sync/diagnostics/index.ts";
import { vaultIn } from "@kushi/core/sync/remote-sync.ts";
import { remoteOf } from "../../adapters/remote-vault.ts";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import { sentences } from "../joining.ts";
import { type Notices, showClosableWarning, useNotices } from "../notice/notices.ts";
import { type TaskStore, useTaskStore } from "../tasks/task-store.ts";
import { inTurn } from "./converting.ts";
import { type InTrash, type Trash, useTrash } from "./deleting.ts";
import type { LeftNotes } from "./left-notes.ts";
import { isBeingMoved, type Moves, useMoves } from "./moves.ts";
import type { OpenNote, OpenNotes } from "./open-notes.ts";
import { useRecorder } from "./recording.ts";
import { deletingImageMessages } from "./deleting-image.messages.ts";
import { remoteViewOf, showRenamingOff, whyRenamingOff } from "./remote-status.ts";
import { type Saving, useSaving } from "./saving-context.ts";
import { findStillUsing } from "./still-using.ts";
import { useVault } from "./vault-context.ts";
import { useVaultListing, type VaultListing } from "./vault-listing.ts";

/** An image of a note, as it was when it was asked about. */
export type ImageInNote = {
  readonly note: NotePath;
  /** The note as it was then, and where in it the image was. */
  readonly asked: NoteText;
  readonly place: EmbedPlace;
  /** What it is called: the name of its file, or of what its link says. */
  readonly name: string;
  /** Its file; undefined for one on the web, or not found. */
  readonly file: NotePath | undefined;
};

/** What deleting one works with. */
export type DeletingIn = {
  readonly vault: Vault;
  readonly autosaves: Pick<Saving["autosaves"], "flush">;
  readonly openNotes: Pick<OpenNotes, "canvasAt" | "unwrittenText" | "hasUnwritten"> & {
    readonly get: (
      path: NotePath,
    ) =>
      | Pick<OpenNote, "text" | "pending" | "composed" | "removeImage" | "putImageBack">
      | undefined;
  };
  readonly histories: Pick<LeftNotes["histories"], "putImageBack">;
  readonly listing: VaultListing;
  readonly tasks: TaskStore;
  readonly trash: Pick<Trash, "putFileAt">;
  readonly moves: Pick<Moves, "follow">;
  readonly notices: Notices;
  readonly clock: Pick<Clock, "now">;
  readonly recorder: ReturnType<typeof useRecorder>;
};

/** Why the file of an image taken out of a note stays. */
type Kept = "used" | "offline" | "notSaved" | "notOnServer" | "notTrashed";

const WHY_KEPT = {
  used: deletingImageMessages.whyUsed,
  offline: deletingImageMessages.whyOffline,
  notSaved: deletingImageMessages.whyNotSaved,
  notOnServer: deletingImageMessages.whyNotOnServer,
  notTrashed: deletingImageMessages.whyNotTrashed,
} as const satisfies Record<Kept, Message>;

/** A file in the trash, for as long as it is. */
type Away = InTrash & { isBack: boolean };

/**
 * The files that deleting images took to the trash and that are still there,
 * of each vault by their paths: the image may be back in any note it was in.
 */
const awayIn = new WeakMap<Vault, Map<NotePath, Away>>();

/** The files on their way there, or looked at for that: no note is to show one again meanwhile. */
const leavingIn = new WeakMap<Vault, Set<NotePath>>();

/** How many images were deleted: each has a notice of its own. */
let count = 0;

/** Where the image is by now. */
type State =
  /** Out of the note, its file where it was, or there is none. */
  | { readonly _tag: "Out" }
  /** Out of the note, its file on its way to the trash, unless that is called off. */
  | { readonly _tag: "Going" }
  | { readonly _tag: "InTrash"; readonly away: Away }
  /** On its way back. */
  | { readonly _tag: "ComingBack" }
  /** In the trash, and it did not come back. */
  | { readonly _tag: "GaveUp"; readonly away: Away }
  /** In the note. */
  | { readonly _tag: "Back" };

/** How many times a note no longer open is written when it keeps changing in between. */
const WRITE_TRIES = 3;

/** Why a file did not come back from the trash, and whether trying again may help. */
const whyNotBack = (
  error: GoneFromTrash | AlreadyExists | ReadVersionError,
): { readonly why: Message; readonly again: boolean } =>
  match(error, {
    GoneFromTrash: () => ({ why: deletingImageMessages.whyNotInTrash, again: false }),
    AlreadyExists: () => ({ why: deletingImageMessages.whyTaken, again: true }),
    FileNotFound: () => ({ why: deletingImageMessages.whyNotPutBack, again: true }),
    VaultAccessFailed: () => ({ why: deletingImageMessages.whyNotPutBack, again: true }),
  });

/** What came of taking a file to the trash; "calledOff" when the image is to be back before it went. */
type PutAway = InTrash | Kept | "calledOff";

/** Takes the file at `path` to the trash, `note` having its image no more, unless anything may use it: then why it stays. */
const putAway = async (
  { vault, autosaves, openNotes, listing, tasks, trash, recorder }: DeletingIn,
  path: NotePath,
  note: () => NotePath,
  isCalledOff: () => boolean,
): Promise<PutAway> => {
  if (listing.provisional()) await listing.firstEnded;
  await autosaves.flush();
  if (openNotes.get(note())?.pending() === true || openNotes.hasUnwritten(note())) {
    return "notSaved";
  }
  const settled = await remoteOf(vault)?.settle([path]);
  if (settled?.reached === false) return "offline";
  // Gone from the server before the note is there, the file would leave other devices a link to nothing.
  const isApart = [...(settled?.apart ?? [])].some((each) => nfc(each) === nfc(note()));
  if (isApart) return "notOnServer";
  // A task another device changed may have just come with that.
  await Promise.all([listing.list(), tasks.read({ quiet: true })]);
  const using = await findStillUsing(vault, { from: path, to: path }, settled, {
    listing,
    openNotes,
    tasks,
  });
  if (using.files.length > 0 || using.tasks || using.unreadCanvases > 0) return "used";
  if (isCalledOff()) return "calledOff";
  const operation = recorder.start("EntryDeleted");
  operation.step("delete");
  const put = await gen(async function* () {
    const version = yield* await vaultIn(vault, operation.id).readVersion(path);
    return yield* await trash.putFileAt(path, version, operation.id);
  });
  const ended = { path: fileAt(path), files: put._tag === "Ok" ? 1 : 0 };
  if (put._tag === "Ok") {
    operation.end({ ...ended, outcome: "deleted" });
    listing.removed(path);
    return put.value;
  }
  const isGone = put.error._tag === "FileNotFound";
  operation.end({ ...ended, outcome: isGone ? "gone" : "failed", ...failureOf(put.error) });
  return "notTrashed";
};

/**
 * Takes `image` out of its note, which is open, and with `withFile` its file
 * to the trash if nothing else uses it. Resolves once that is over; the image
 * is out of the note before that, as soon as no word is composed there.
 */
export const deleteImage = async (
  parts: DeletingIn,
  { note, asked, place, name, file }: ImageInNote,
  withFile: boolean,
): Promise<void> => {
  const { vault, autosaves, openNotes, histories, listing, moves, notices, clock } = parts;
  count += 1;
  const key = `deleted-image:${count}`;
  const noteNow = moves.follow(note);
  /** Where the file is, or was before it went to the trash. */
  let fileNow = moves.follow(file ?? note);
  let state: State = { _tag: "Back" };
  const away = awayIn.get(vault) ?? new Map<NotePath, Away>();
  awayIn.set(vault, away);
  const leaving = leavingIn.get(vault) ?? new Set<NotePath>();
  leavingIn.set(vault, leaving);

  /** The file, if it is in the trash, whichever note it went from, with the image out of this one as `out` says. */
  const awayNow = (out: State): Away | undefined => {
    if (file === undefined) return undefined;
    if ("away" in out && !out.away.isBack) return out.away;
    const path = fileNow();
    return listing.noteListFiles()?.some((each) => each.path === path) === true
      ? undefined
      : away.get(path);
  };

  await openNotes.get(noteNow())?.composed();
  const step: RemovalStep = {
    undo: () => {
      switch (state._tag) {
        case "Out":
        case "InTrash":
        case "GaveUp":
          if (awayNow(state) === undefined && !(file !== undefined && leaving.has(fileNow()))) {
            state = { _tag: "Back" };
            notices.dismiss(key);
            return "now";
          }
          if (state._tag === "GaveUp") return "gone";
          bringBack();
          return "waits";
        case "Going":
          bringBack();
          return "waits";
        case "ComingBack":
          return "waits";
        case "Back":
          return "now";
        default:
          return unreachable(state);
      }
    },
    redone: () => void wasTakenOut(),
  };
  const removed = openNotes.get(noteNow())?.removeImage(asked, place, step);
  if (removed === undefined) {
    notices.show({ key, tone: "info", text: t(deletingImageMessages.notFound, { name }) });
    return;
  }

  /** Puts the image back in the note, its file being there; whether that could be. */
  const putInNote = async (): Promise<boolean> => {
    const putInEditor = (open: { readonly putImageBack: OpenNote["putImageBack"] }) => {
      open.putImageBack(step, removed);
      // From here on it can be taken out again.
      state = { _tag: "Back" };
    };
    await openNotes.get(noteNow())?.composed();
    const path = noteNow();
    const open = openNotes.get(path);
    if (open !== undefined) {
      putInEditor(open);
      await autosaves.flush();
      return true;
    }
    await autosaves.flush();
    // What could not be written of it is not in the file: writing that would lose it.
    if (openNotes.hasUnwritten(path)) return false;
    const written = await retryingChangedOutside(WRITE_TRIES, () =>
      gen(async function* () {
        const { text, version } = yield* await vault.readNote(path);
        // Opened meanwhile.
        const now = openNotes.get(path);
        if (now !== undefined) {
          await now.composed();
          putInEditor(now);
          return undefined;
        }
        const back = histories.putImageBack(path, text, step, removed);
        const wrote = yield* await vault.writeNote(path, back.text, version);
        back.written();
        return wrote;
      }),
    );
    if (written._tag === "Err") return false;
    // Not every vault says when it wrote it.
    const { value } = written;
    if (value === undefined) await autosaves.flush();
    else listing.written(path, value.modifiedAt ?? clock.now().getTime(), value);
    return true;
  };

  /** Has the file out of the trash and back where it was; else why not, and whether trying again may help. */
  const restore = async (trashed: Away) => {
    const path = fileNow();
    const off = whyRenamingOff(remoteViewOf(vault), path);
    if (off === "offline") return { why: deletingImageMessages.whyNotRestoredOffline, again: true };
    if (off === "firstSync") {
      return { why: deletingImageMessages.whyNotRestoredFirstSync, again: true };
    }
    const restored = await trashed.restore();
    if (restored._tag === "Err") return whyNotBack(restored.error);
    trashed.isBack = true;
    away.delete(path);
    fileNow = moves.follow(path);
    await listing.list("own");
    return undefined;
  };

  const isOutAgain = () => state._tag !== "ComingBack" && state._tag !== "Back";

  /** The file first, if it is in the trash (`trashed`), then the image in the note. In its turn (`inTurn`). */
  const comeBack = async (trashed: Away | undefined) => {
    const failed = trashed && (await restore(trashed));
    if (trashed !== undefined && failed !== undefined) {
      state = { _tag: "GaveUp", away: trashed };
      showClosableWarning(
        notices,
        key,
        sentences(t(deletingImageMessages.notRestored, { name }), t(failed.why)),
        failed.again ? [{ label: t(commonMessages.tryAgain), run: bringBack }] : [],
      );
      return;
    }
    const isBack = await putInNote();
    // Taken out again while it was being saved: that has its own notice.
    if (isBack && isOutAgain()) return;
    state = { _tag: "Back" };
    if (isBack) {
      notices.show({ key, tone: "info", text: t(deletingImageMessages.restored, { name }) });
      return;
    }
    const where = file === undefined ? undefined : t(deletingImageMessages.fileIsThere);
    const text = sentences(t(deletingImageMessages.notPutBack, { name }), where);
    showClosableWarning(notices, key, text);
  };

  /** Has the image back, unless it is, or is about to be. */
  const bringBack = () => {
    if (state._tag === "Back" || state._tag === "ComingBack") return;
    const before = state;
    state = { _tag: "ComingBack" };
    // In place of the notice there was: its button would ask for this again.
    const text = t(deletingImageMessages.restoring, { name });
    notices.show({ key, tone: "info", text, stays: true });
    // Else what takes the file away sees to it.
    if (before._tag === "Going") return;
    void inTurn(vault, () => comeBack(awayNow(before)));
  };

  const say = (message: Message<"name">, why?: Message) =>
    notices.show({
      key,
      tone: "info",
      text: sentences(t(message, { name }), why && t(why)),
      actions: [{ label: t(deletingImageMessages.undo), run: bringBack }],
    });

  /** The image is out of the note, now or made so again. */
  const wasTakenOut = async () => {
    if (file === undefined || !withFile) {
      state = { _tag: "Out" };
      say(deletingImageMessages.removed);
      return;
    }
    state = { _tag: "Going" };
    await inTurn(vault, async () => {
      const isCalledOff = () => state._tag !== "Going";
      const path = fileNow();
      leaving.add(path);
      const put = await putAway(parts, path, noteNow, isCalledOff);
      leaving.delete(path);
      const trashed = typeof put === "string" ? undefined : { ...put, isBack: false };
      if (trashed !== undefined) away.set(path, trashed);
      if (isCalledOff()) {
        await comeBack(trashed);
        return;
      }
      state = trashed === undefined ? { _tag: "Out" } : { _tag: "InTrash", away: trashed };
      if (typeof put !== "string") say(deletingImageMessages.deleted);
      else say(deletingImageMessages.removed, put === "calledOff" ? undefined : WHY_KEPT[put]);
    });
    await listing.list("own");
  };
  await wasTakenOut();
};

/** Deletes an image from a note of the open vault (`deleteImage`). */
export const useDeleteImage = (): ((image: ImageInNote, withFile: boolean) => Promise<void>) => {
  const vault = useVault();
  const { autosaves, openNotes, leftNotes } = useSaving();
  const listing = useVaultListing();
  const tasks = useTaskStore();
  const trash = useTrash();
  const moves = useMoves();
  const notices = useNotices();
  const recorder = useRecorder();
  const { clock } = useRouteContext({ from: "__root__" });
  return async (image, withFile) => {
    if (image.file !== undefined && isBeingMoved(moves.underWay(), image.file)) {
      showRenamingOff(notices, "underWay");
      return;
    }
    const { histories } = leftNotes;
    const parts = { vault, autosaves, openNotes, histories, listing, tasks, trash, moves, notices };
    await deleteImage({ ...parts, clock, recorder }, image, withFile);
  };
};
