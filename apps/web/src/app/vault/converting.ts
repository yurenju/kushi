/**
 * Converting an image of the vault to WebP (轉成 WebP): the WebP is stored
 * beside it and put in its place (`replaceImage`). Undoing that (復原), from
 * the notice or, converted from a note, with Ctrl+Z there, does the same the
 * other way round with the original back from the trash, and making it again
 * (重做) with that same WebP.
 */
import { webpNameOf } from "@kushi/core/core/images/index.ts";
import {
  type AlreadyExists,
  ChangedOutside,
  childPath,
  type CreateFileError,
  type FileVersion,
  folderOf,
  type GoneFromTrash,
  matchKey,
  nameOf,
  nextFreeName,
  type NotePath,
  type ReadVersionError,
  type RestoreFileError,
  sameVersion,
  type TrashFileError,
  type Vault,
} from "@kushi/core/core/vault/index.ts";
import { type AsyncResult, fail, gen, match, unreachable } from "@kushi/core/lib/result/index.ts";
import type { DiagnosticId } from "@kushi/core/sync/diagnostics/index.ts";
import { type Message } from "@kushi/core/lib/i18n/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import { sentences } from "../joining.ts";
import { type NoticeAction, showClosableWarning, useNotices } from "../notice/notices.ts";
import { useOpening, usePanes } from "../panes/panes.tsx";
import { useTaskStore } from "../tasks/task-store.ts";
import { useComingBack } from "./coming-back.ts";
import { convertingMessages } from "./converting.messages.ts";
import { type InTrash, useTrash } from "./deleting.ts";
import { ImageExcluded, type ImageStore, useImageStore } from "./image-store.ts";
import { excludedPathsOf } from "./importing.ts";
import { LINKS_NOTICE, showRewritten } from "./moving.ts";
import { entryMenuMessages } from "./entry-menu.messages.ts";
import { isBeingMoved, useMoves } from "./moves.ts";
import { useRecorder } from "./recording.ts";
import { remoteViewOf, type RenamingOffNow, whyRenamingOff } from "./remote-status.ts";
import { type Left, type Replaced, replaceImage } from "./replacing-image.ts";
import { useSaving } from "./saving-context.ts";
import { useCapabilities, useVault } from "./vault-context.ts";
import { useVaultListing, type VaultListing } from "./vault-listing.ts";

/** An image converted, the original not touched yet. */
export type ConvertedImage = {
  /** The original, and its version that was converted. */
  readonly path: NotePath;
  readonly version: FileVersion;
  readonly webp: Blob;
};

/** Where the image at `path` goes as a WebP: beside it, under its name or the first free one after. */
export const webpPathOf = (path: NotePath, taken: readonly NotePath[]): NotePath => {
  const keys = new Set(taken.map(matchKey));
  const folder = folderOf(path);
  const isTaken = (name: string) => keys.has(matchKey(childPath(folder, name)));
  return childPath(folder, nextFreeName(webpNameOf(nameOf(path)), isTaken));
};

/** Every path the vault has something at, as last listed, or that an image being stored is said to be at. */
export const pathsTaken = (
  listing: Pick<VaultListing, "files" | "folders">,
  images: Pick<ImageStore, "coming">,
): NotePath[] => [
  ...(listing.files()?.targets.map(({ path }) => path) ?? []),
  ...(listing.folders() ?? []),
  ...images.coming(),
];

/** An image where it was put, and its version there. */
type Placed = { readonly path: NotePath; readonly version: FileVersion };

/** Stores the WebP in a file of its own, if the original is still what was converted. */
const store = (
  vault: Vault,
  { path, version, webp }: ConvertedImage,
  taken: () => readonly NotePath[],
): AsyncResult<Placed, ChangedOutside | ImageExcluded | CreateFileError | ReadVersionError> =>
  gen(async function* () {
    const [rules, content] = await Promise.all([excludedPathsOf(vault), webp.arrayBuffer()]);
    const now = yield* await vault.readVersion(path);
    if (!sameVersion(now, version)) return yield* fail(new ChangedOutside(path));
    const there = [...taken()];
    for (;;) {
      const to = webpPathOf(path, there);
      if (rules.isExcluded(to, "file")) return yield* fail(new ImageExcluded());
      const made = await vault.createFile(to, new Uint8Array(content));
      if (made._tag === "Ok") return { path: to, version: made.value };
      // Made by another meanwhile.
      if (made.error._tag !== "AlreadyExists") return yield* fail(made.error);
      there.push(to);
    }
  });

/** The conversions, and deletions of images (刪除圖片), going on in each vault: one at a time, so an image asked for twice is converted once. */
const goingOn = new WeakMap<Vault, Promise<void>>();

/** Runs `work` once those begun in `vault` before it are done. */
export const inTurn = (vault: Vault, work: () => Promise<void>): Promise<void> => {
  const mine = (goingOn.get(vault) ?? Promise.resolve()).then(work, work);
  goingOn.set(vault, mine);
  return mine;
};

/** The two images of a conversion: the one in use now is one of them. */
type Which = "original" | "webp";

/** One of them: where it is, by the moves made in Kushi since, or in the trash. */
type Image =
  | {
      readonly path: () => NotePath;
      /** The version it has there; undefined once it was changed while the other took its place. */
      readonly version: FileVersion | undefined;
    }
  | { readonly inTrash: InTrash; readonly from: NotePath };

/** Where `image` is, if the file there is still that one: another may have its path by now. */
const stillThere = (
  vault: Vault,
  { path, version }: Extract<Image, { version: unknown }>,
): AsyncResult<Placed, ChangedOutside | ReadVersionError> =>
  gen(async function* () {
    const there = path();
    const now = yield* await vault.readVersion(there);
    if (version !== undefined && !sameVersion(now, version)) {
      return yield* fail(new ChangedOutside(there));
    }
    return { path: there, version: now };
  });

/** Puts `image` back where it was, unless it is there, for it to take the place of `other`, which still is what it was. */
const putBack = (
  vault: Vault,
  image: Image,
  other: Extract<Image, { version: unknown }>,
  operation: DiagnosticId | undefined,
): AsyncResult<Placed, ChangedOutside | RestoreFileError | ReadVersionError> =>
  gen(async function* () {
    yield* await stillThere(vault, other);
    if (!("inTrash" in image)) return yield* await stillThere(vault, image);
    return { path: image.from, version: yield* await image.inTrash.restore(operation) };
  });

const OFF = {
  offline: convertingMessages.whyOffline,
  firstSync: convertingMessages.whyFirstSync,
  unsynced: convertingMessages.whyUnsynced,
  unsyncedInside: convertingMessages.whyUnsynced,
  underWay: entryMenuMessages.underWaySaid,
} as const satisfies Record<RenamingOffNow, unknown>;

/** Why an image was not converted, as the notice says it. */
const whyNot = (
  error: ChangedOutside | ImageExcluded | CreateFileError | ReadVersionError,
  original: NotePath,
): string =>
  match(error, {
    ChangedOutside: () => t(convertingMessages.whyChanged),
    // Its folder may be what is gone, or be a file by now.
    FileNotFound: ({ path }) =>
      t(path === original ? convertingMessages.whyGone : convertingMessages.whyNotStored),
    ImageExcluded: () => t(convertingMessages.whyExcluded),
    AlreadyExists: () => t(convertingMessages.whyNotStored),
    FileTooLarge: () => t(convertingMessages.whyNotStored),
    VaultAccessFailed: () => t(convertingMessages.whyNotStored),
  });

/** What is said once `name`, the one or the other, is in use. */
const SAID = {
  webp: {
    done: convertingMessages.converted,
    linksLeft: convertingMessages.linksLeft,
    notOnServer: convertingMessages.notOnServer,
    changed: convertingMessages.originalChanged,
    gone: convertingMessages.originalGone,
    stays: convertingMessages.originalStays,
    going: convertingMessages.convertingAgain,
    not: convertingMessages.notConverted,
    off: OFF,
    whyNotInTrash: convertingMessages.whyWebpNotInTrash,
    whyTaken: convertingMessages.whyWebpTaken,
    whyGone: convertingMessages.whyWebpGone,
    whyEdited: convertingMessages.whyWebpEdited,
    whyOtherEdited: convertingMessages.whyEdited,
    whyOtherGone: convertingMessages.whyGone,
  },
  original: {
    done: convertingMessages.undone,
    linksLeft: convertingMessages.undoneLinksLeft,
    notOnServer: convertingMessages.undoneNotOnServer,
    changed: convertingMessages.undoneChanged,
    gone: convertingMessages.undoneGone,
    stays: convertingMessages.undoneStays,
    going: convertingMessages.undoing,
    not: convertingMessages.notUndone,
    off: {
      offline: convertingMessages.whyNotUndoneOffline,
      firstSync: convertingMessages.whyNotUndoneFirstSync,
      unsynced: convertingMessages.whyNotUndoneUnsynced,
      unsyncedInside: convertingMessages.whyNotUndoneUnsynced,
      underWay: entryMenuMessages.underWaySaid,
    },
    whyNotInTrash: convertingMessages.whyNotInTrash,
    whyTaken: convertingMessages.whyTaken,
    whyGone: convertingMessages.whyGone,
    whyEdited: convertingMessages.whyEdited,
    whyOtherEdited: convertingMessages.whyWebpEdited,
    whyOtherGone: convertingMessages.whyWebpGone,
  },
} as const satisfies Record<Which, unknown>;

/** Why one was not put back in place of the other, and whether trying again may help. */
const whyNotBack = (
  error: ChangedOutside | GoneFromTrash | AlreadyExists | ReadVersionError,
  which: Which,
  other: NotePath,
): { readonly why: Message; readonly again: boolean } =>
  match(error, {
    ChangedOutside: ({ path }) => ({
      why: path === other ? SAID[which].whyOtherEdited : SAID[which].whyEdited,
      again: false,
    }),
    GoneFromTrash: () => ({ why: SAID[which].whyNotInTrash, again: false }),
    AlreadyExists: () => ({ why: SAID[which].whyTaken, again: true }),
    FileNotFound: ({ path }) => ({
      why: path === other ? SAID[which].whyOtherGone : SAID[which].whyGone,
      again: false,
    }),
    VaultAccessFailed: () => ({ why: convertingMessages.whyNotPutBack, again: true }),
  });

/** What is said of one that did not go to the trash. */
const notTrashed = (error: TrashFileError, which: Which, name: string): string =>
  match(error, {
    ChangedOutside: () => t(SAID[which].changed, { name }),
    FileNotFound: () => t(SAID[which].gone, { name }),
    VaultAccessFailed: () => t(SAID[which].stays, { name }),
  });

/** What asks for a conversion: the image and, where it was asked for in one, the note. */
export type Converting = {
  /** The note it was converted from: undoing in it undoes the conversion in its turn. */
  readonly note?: NotePath | undefined;
  /** An image was replaced by the one at `to`, once it is in the trash, just before it goes off the lists. */
  readonly onReplaced?: ((to: NotePath) => void) | undefined;
};

/**
 * Puts a converted image in place of the original, and says in a notice how
 * that went, with a button that undoes it (復原).
 */
export const useConvertImage = (): ((
  image: ConvertedImage,
  converting?: Converting,
) => Promise<void>) => {
  const vault = useVault();
  const capabilities = useCapabilities();
  const { autosaves, openNotes, leftNotes } = useSaving();
  const listing = useVaultListing();
  const images = useImageStore();
  const comingBack = useComingBack();
  const tasks = useTaskStore();
  const notices = useNotices();
  const opening = useOpening();
  const recorder = useRecorder();
  const panes = usePanes();
  const trash = useTrash();
  const moves = useMoves();
  /** Why the image at `path` cannot be converted, or put back, now: why it could not be renamed. */
  const whyOff = (path: NotePath): RenamingOffNow | undefined =>
    isBeingMoved(moves.underWay(), path) ? "underWay" : whyRenamingOff(remoteViewOf(vault), path);
  const parts = {
    vault,
    capabilities,
    autosaves,
    openNotes,
    leftNotes,
    listing,
    tasks,
    trash,
    notices,
    recorder,
    panes,
    comingBack,
  };

  /** Says that `which` is in use now, and what became of the other; `actions` go with it. */
  const sayReplaced = (
    which: Which,
    to: NotePath,
    left: Left,
    actions: readonly NoticeAction[],
  ) => {
    const said = SAID[which];
    const name = nameOf(to);
    const warn = (text: string) => showClosableWarning(notices, LINKS_NOTICE, text, actions);
    switch (left._tag) {
      case "InTrash":
        notices.show({
          key: LINKS_NOTICE,
          tone: "info",
          text: t(said.done, { name }),
          ...(actions.length === 0 ? {} : { actions }),
        });
        return;
      case "MayBeUsed":
        showRewritten(
          notices,
          left,
          left.descriptions,
          (path) => opening.open({ kind: "file", path }),
          { first: t(said.linksLeft, { name }), actions },
        );
        return;
      case "NotOnServer":
        warn(t(said.notOnServer, { name }));
        return;
      case "NotTrashed":
        warn(notTrashed(left.error, which, name));
        return;
      default:
        unreachable(left);
    }
  };

  /** The conversion once the WebP is in use, for it to be undone and made again. */
  const conversionOf = (
    { path, version, webp }: ConvertedImage,
    { onReplaced }: Pick<Converting, "onReplaced">,
  ) => {
    const both: Record<Which, Image | undefined> = {
      original: { path: moves.follow(path), version },
      webp: undefined,
    };
    let inUse: Which = "original";
    /** The one to be in use once what was asked for is done. */
    let wanted: Which = "webp";
    let asked = 0;
    /** Undoing it failed: it is no step to undo any more, only the notice tries again. */
    let gaveUp = false;

    /** `which` is in use now, and the other, last at `from`, is where `left` says. */
    const replaced = (
      which: Which,
      from: NotePath,
      done: Extract<Replaced<unknown>, { _tag: "Replaced" }>,
    ) => {
      const other = which === "webp" ? "original" : "webp";
      const { left } = done;
      const before = both[other];
      both[which] = { path: moves.follow(done.to), version: done.version };
      const wasChanged = left._tag === "NotTrashed" && left.error._tag === "ChangedOutside";
      if (left._tag === "InTrash") both[other] = { from, inTrash: left.inTrash };
      else if (wasChanged && before !== undefined && "path" in before) {
        both[other] = { path: before.path, version: undefined };
      }
      inUse = which;
      gaveUp = false;
      const isGone = left._tag === "NotTrashed" && left.error._tag === "FileNotFound";
      if (left._tag === "InTrash") onReplaced?.(done.to);
      if (left._tag === "InTrash" || isGone) listing.removed(from);
      const undo = { label: t(convertingMessages.undo), run: () => void ask("original") };
      sayReplaced(which, done.to, left, which === "webp" ? [undo] : []);
    };

    const putInUse = async (which: Which) => {
      const [image, other] = [both[which], both[which === "webp" ? "original" : "webp"]];
      if (inUse === which || image === undefined || other === undefined) return;
      // The one in use is never in the trash, and its version is known.
      if (!("path" in other) || other.version === undefined) return;
      const from = other.path();
      const said = SAID[which];
      const failed = (why: Message, again: boolean) => {
        gaveUp = true;
        showClosableWarning(
          notices,
          LINKS_NOTICE,
          sentences(t(said.not, { name: nameOf(path) }), t(why)),
          again ? [{ label: t(commonMessages.tryAgain), run: () => void ask(which) }] : [],
        );
      };
      const off = whyOff(from);
      if (off !== undefined) {
        failed(said.off[off], true);
        return;
      }
      await replaceImage(
        parts,
        {
          from,
          version: other.version,
          place: (asking, operation) => putBack(asking, image, other, operation),
          about: { way: which === "webp" ? "redo" : "undo", bytes: webp.size },
        },
        (done) => {
          switch (done._tag) {
            case "NotReached":
              failed(said.off.offline, true);
              return;
            case "NotPlaced": {
              const { why, again } = whyNotBack(done.error, which, from);
              failed(why, again);
              return;
            }
            case "Replaced":
              replaced(which, from, done);
              return;
            default:
              unreachable(done);
          }
        },
      );
    };

    /** Has `which` in use, once what was asked for before is done; false when it is, or is about to be. */
    const ask = (which: Which): boolean => {
      if (wanted === which) return false;
      wanted = which;
      asked += 1;
      // In place of the notice there was: its button would ask for this again.
      const text = t(SAID[which].going, { name: nameOf(path) });
      notices.show({ key: LINKS_NOTICE, tone: "info", text, stays: true });
      void inTurn(vault, async () => {
        await putInUse(which);
        asked -= 1;
        // One that failed is not in use after all, and can be asked for again.
        if (asked === 0) wanted = inUse;
      });
      return true;
    };
    return { replaced, undo: () => !gaveUp && ask("original"), redo: () => ask("webp") };
  };

  const run = async (image: ConvertedImage, { note, onReplaced }: Converting) => {
    const from = image.path;
    const notConverted = (why: string) =>
      showClosableWarning(
        notices,
        `not-converted:${from}`,
        sentences(t(convertingMessages.notConverted, { name: nameOf(from) }), why),
      );
    const off = whyOff(from);
    if (off !== undefined) {
      notConverted(t(OFF[off]));
      return;
    }
    const { replaced, undo, redo } = conversionOf(image, { onReplaced });
    await replaceImage(
      parts,
      {
        from,
        version: image.version,
        place: (asking) => store(asking, image, () => pathsTaken(listing, images)),
        onRewriting: async () => {
          if (note === undefined) return;
          const step = { undo, redo };
          const open = openNotes.get(note);
          if (open !== undefined) {
            open.addOutsideStep(step);
            return;
          }
          // Left meanwhile, it has the step once it is come back to.
          const file = await vault.readNote(note);
          if (file._tag === "Ok") leftNotes.histories.addOutsideStep(note, file.value.text, step);
        },
        about: { bytes: image.webp.size },
      },
      (done) => {
        switch (done._tag) {
          case "NotReached":
            notConverted(t(OFF.offline));
            return;
          case "NotPlaced":
            notConverted(whyNot(done.error, from));
            return;
          case "Replaced":
            replaced("webp", from, done);
            return;
          default:
            unreachable(done);
        }
      },
    );
  };
  return (image, converting = {}) => inTurn(vault, () => run(image, converting));
};
