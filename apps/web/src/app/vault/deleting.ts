/**
 * Deleting (刪除) in the open vault: a file goes to the trash (垃圾桶) of
 * where the vault is kept, never away for good (ADR 0018), and a folder's
 * files go there one by one. No link to them is rewritten: they work again
 * once the files are put back.
 */
import { panesOf, show, shownIn, type PaneItem } from "@kushi/core/core/panes/index.ts";
import { dayOfDailyNote } from "@kushi/core/core/daily-notes/index.ts";
import type { Day } from "@kushi/core/core/tasks/index.ts";
import { focusIsOnRow } from "./focus-stays.ts";
import {
  ChangedOutside,
  FileNotFound,
  type FileVersion,
  filesIn,
  folderAt,
  type FolderNotEmpty,
  GoneFromTrash,
  isWithin,
  moveToTrash,
  nameOf,
  type NotePath,
  type RestoreFileError,
  restoreFromTrash,
  retryingChangedOutside,
  sameVersion,
  type TrashFileError,
  type Vault,
  type VaultAccessFailed,
  type VaultFolder,
  visibleTree,
} from "@kushi/core/core/vault/index.ts";
import {
  type AsyncResult,
  err,
  fail,
  gen,
  match,
  ok,
  unreachable,
} from "@kushi/core/lib/result/index.ts";
import type { ExtendedCapabilities } from "@kushi/core/sync/capabilities.ts";
import {
  type DiagnosticId,
  failureOf,
  fileAt,
  folderAt as folderPath,
} from "@kushi/core/sync/diagnostics/index.ts";
import { forgetCanvasPlace } from "../canvas/canvas-places.ts";
import { adapterIn, vaultIn } from "@kushi/core/sync/remote-sync.ts";
import { useVaultSettings } from "../settings/vault-settings.ts";
import { isBeingMoved, useMoves } from "./moves.ts";
import { showRenamingOff } from "./remote-status.ts";
import { type Notices, showClosableWarning, useNotices } from "../notice/notices.ts";
import { fileAbout, filesIn as filesOpenIn, usePanes } from "../panes/panes.tsx";
import { shownName } from "./moving.ts";
import type { OpenFile } from "@kushi/core/workflows/open-files.ts";
import { useRecorder } from "./recording.ts";
import { useSaving } from "./saving-context.ts";
import { useCapabilities, useVault } from "./vault-context.ts";
import { useVaultListing } from "./vault-listing.ts";
import { deletingMessages } from "./deleting.messages.ts";
import { deletingImageMessages } from "./deleting-image.messages.ts";
import { t } from "../../lib/i18n/index.ts";

/** A file put in the trash, which that very file can be put back from. */
export type InTrash = {
  /** Puts it back where it was; resolves to its version there. */
  readonly restore: (operation?: DiagnosticId) => AsyncResult<FileVersion, RestoreFileError>;
};

/** Where the open vault puts what is deleted (垃圾桶), and how the screen says it. */
export type Trash = {
  /**
   * Puts the file at `path` there, as it is now, its requests part of
   * `operation` in the Diagnostic Log (診斷紀錄). One that fails stays where it is.
   */
  readonly putFile: (path: NotePath, operation?: DiagnosticId) => AsyncResult<void, TrashFileError>;
  /** The same, only if it is still at `expected`: else ChangedOutside, and it stays. */
  readonly putFileAt: (
    path: NotePath,
    expected: FileVersion,
    operation?: DiagnosticId,
  ) => AsyncResult<InTrash, TrashFileError>;
  /** What the dialog says will happen. */
  readonly explanation: string;
  /** What the dialog says of an image taken out of a note (刪除圖片). */
  readonly explanationOfImage: string;
  /** What the notice says once it is done. */
  readonly done: (name: string) => string;
};

/** The trash of a vault in a folder on this computer: its `.trash/`, as Obsidian has it. */
const folderTrash = (vault: Vault): Trash => ({
  putFile: async (path) => {
    const put = await moveToTrash(vault, path);
    return put._tag === "Ok" ? ok(undefined) : put;
  },
  putFileAt: (path, expected) =>
    gen(async function* () {
      const version = yield* await vault.readVersion(path);
      if (!sameVersion(version, expected)) return yield* fail(new ChangedOutside(path));
      const inTrash = yield* await moveToTrash(vault, path);
      return { restore: () => restoreFromTrash(vault, inTrash, path) };
    }),
  explanation: t(deletingMessages.toVaultTrash),
  explanationOfImage: t(deletingImageMessages.toVaultTrash),
  done: (name) => t(deletingMessages.inVaultTrash, { name }),
});

/** How many times a file is put in the server's trash when it keeps changing elsewhere in between. */
const TRASH_TRIES = 3;

/**
 * The trash of a vault read and written on a server that has one
 * (`trashFile`), its files kept for 30 days: offline too, the file going
 * there once the server is reached.
 */
const serverTrash = (
  vault: Vault,
  trashFile: ExtendedCapabilities["trashFile"],
  restoreTrashed: ExtendedCapabilities["restoreTrashed"] | undefined,
): Trash => ({
  // Deleted as it is now: one changed elsewhere since its version was read goes at its new one.
  putFile: (path, operation) => {
    const asked = adapterIn({ vault, capabilities: { trashFile } }, operation);
    const put = asked.capabilities.trashFile ?? trashFile;
    return retryingChangedOutside(TRASH_TRIES, () =>
      gen(async function* () {
        const version = yield* await asked.vault.readVersion(path);
        yield* await put(path, version);
      }),
    );
  },
  putFileAt: (path, expected, operation) =>
    gen(async function* () {
      const { capabilities } = adapterIn({ vault, capabilities: { trashFile } }, operation);
      const inTrash = yield* await (capabilities.trashFile ?? trashFile)(path, expected);
      return {
        restore: async (restoring?: DiagnosticId) => {
          const asked = adapterIn({ vault, capabilities: {} }, restoring);
          const putBack = asked.capabilities.restoreTrashed ?? restoreTrashed;
          return putBack === undefined ? err(new GoneFromTrash(path)) : putBack(inTrash);
        },
      };
    }),
  explanation: t(deletingMessages.toTrash),
  explanationOfImage: t(deletingImageMessages.toTrash),
  done: (name) => t(deletingMessages.inTrash, { name }),
});

/**
 * The open vault's trash: the server's when the vault offers it
 * (`trashFile`), else the vault's own `.trash/`. A Local Copy has its
 * folder's; while that folder waits for the browser's permission, the vault
 * is read and written on the server and offers the server's.
 */
export const useTrash = (): Trash => {
  const vault = useVault();
  const { trashFile, restoreTrashed } = useCapabilities();
  return trashFile === undefined
    ? folderTrash(vault)
    : serverTrash(vault, trashFile, restoreTrashed);
};

/** The note, open or closed, has changes that could not be saved: deleting it would lose them. */
export class NotSaved {
  readonly _tag = "NotSaved";
  constructor(readonly path: NotePath) {}
}

export type DeleteFileError = NotSaved | TrashFileError;

/** What deleting works with. */
type Deleting = {
  readonly vault: Vault;
  readonly trash: Trash;
  /** The note or the canvas open at a path, if one is. */
  readonly editorAt: (path: NotePath) => OpenFile | undefined;
  /** Resolves once no word is composed in the note open at a path. */
  readonly composedAt: (path: NotePath) => Promise<void>;
  /** Whether the note at a path was closed with changes that could not be written. */
  readonly closedUnwritten: (path: NotePath) => boolean;
  /** Called as each file goes to the trash, no text of it left in an editor. */
  readonly onDeleted: (path: NotePath) => void;
};

/**
 * Deletes one file: puts it in `trash`, for its editor, if one is open
 * (`editorAt`), to write nothing more. Every change typed is to be written
 * before (`AutosaveGroup.flush`); a note that still has some, open or
 * closed, is not deleted. Text typed while the file moves is not in the
 * trash: the note then stays open, and writing it finds the file gone, which
 * asks whether to put it back (存回原處), as for one deleted outside Kushi.
 */
const deleteOneFile = async (
  { vault, trash, editorAt, composedAt, closedUnwritten, onDeleted }: Deleting,
  path: NotePath,
): AsyncResult<void, DeleteFileError> => {
  const editor = editorAt(path);
  if (editor?.pending() === true || closedUnwritten(path)) {
    // Changes to a note gone outside cannot be saved either: say it is gone.
    const there = await vault.readVersion(path);
    const gone = there._tag === "Err" && there.error._tag === "FileNotFound";
    return err(gone ? new FileNotFound(path) : new NotSaved(path));
  }
  const resume = await editor?.hold();
  const put = await trash.putFile(path);
  // A word being composed is typed meanwhile, or given up: known once it ends.
  if (put._tag === "Ok") await composedAt(path);
  const typedMeanwhile = editor?.pending() === true;
  if (put._tag === "Ok" && !typedMeanwhile) {
    editor?.deleted();
    onDeleted(path);
  }
  resume?.();
  return put;
};

/** A folder's delete stopped, or left something of it: what went before stays in the trash. */
class FolderNotDeleted {
  readonly _tag = "FolderNotDeleted";
  constructor(
    /** Whether any of it was deleted. */
    readonly partly: boolean,
    /** The file or folder in it (or itself) that is still there. */
    readonly failed: NotePath,
    readonly error: Exclude<DeleteFileError, FileNotFound> | FolderNotEmpty,
  ) {}
}

/** FileNotFound: no folder is at the path. VaultAccessFailed: what is in it cannot be listed. */
type DeleteFolderError = FileNotFound | FolderNotDeleted | VaultAccessFailed;

/** `folder` and every folder in it, each after the folders in it. */
const foldersDeepestFirst = (folder: VaultFolder): readonly NotePath[] => [
  ...folder.children.flatMap((entry) =>
    entry.kind === "folder" ? foldersDeepestFirst(entry) : [],
  ),
  folder.path,
];

/**
 * Deletes the folder at `path` as it is now, whatever the last listing
 * showed: each file in it goes to the trash, those gone outside meanwhile
 * skipped, then the folders left are removed, deepest first. Notes with
 * changes that could not be written go first, then those open in an editor,
 * right after their changes were written: one that cannot be saved stops it
 * before anything is deleted. A file that fails
 * stops it there. A folder with something in it again, or with a dot entry
 * the vault does not list (`.DS_Store`), stays, the others removed.
 */
const deleteFolder = async (
  deleting: Deleting,
  path: NotePath,
): AsyncResult<void, DeleteFolderError> => {
  const { vault, editorAt, closedUnwritten } = deleting;
  const listed = await vault.listTree();
  if (listed._tag === "Err") return listed;
  const folder = folderAt(visibleTree(listed.value), path);
  if (folder === undefined) return err(new FileNotFound(path));
  const files = filesIn(folder.children).map((file) => file.path);
  const turn = (file: NotePath) =>
    closedUnwritten(file) ? 0 : editorAt(file) !== undefined ? 1 : 2;
  let partly = false;
  for (const file of files.toSorted((a, b) => turn(a) - turn(b))) {
    const deleted = await deleteOneFile(deleting, file);
    if (deleted._tag === "Ok") partly = true;
    else if (deleted.error._tag !== "FileNotFound") {
      return err(new FolderNotDeleted(partly, file, deleted.error));
    }
  }
  let notEmpty: FolderNotEmpty | undefined;
  for (const each of foldersDeepestFirst(folder)) {
    const removed = await vault.removeEmptyFolder(each);
    if (removed._tag === "Ok") {
      partly = true;
      continue;
    }
    const stopped = match(removed.error, {
      VaultAccessFailed: (error): DeleteFolderError | undefined =>
        new FolderNotDeleted(partly, each, error),
      FolderNotEmpty: (error) => {
        notEmpty ??= error;
        return undefined;
      },
      // The folder itself: moved away whole, just after it was listed.
      FileNotFound: (error) => (each === path && !partly ? error : undefined),
    });
    if (stopped !== undefined) return err(stopped);
  }
  return notEmpty === undefined
    ? ok(undefined)
    : err(new FolderNotDeleted(partly, notEmpty.path, notEmpty));
};

/** How a deletion went, as the Diagnostic Log (診斷紀錄) tells it. */
const recordedAs = (error: DeleteFileError | DeleteFolderError) => {
  switch (error._tag) {
    case "FileNotFound":
      return { outcome: "gone", ...failureOf(error) } as const;
    case "FolderNotDeleted":
      return {
        outcome: error.partly ? "partly" : "failed",
        ...failureOf(error.error),
        // Whether it is a file or a folder follows from what failed.
        stoppedAt:
          error.error._tag === "FolderNotEmpty" ? folderPath(error.failed) : fileAt(error.failed),
      } as const;
    case "ChangedOutside":
    case "NotSaved":
    case "VaultAccessFailed":
      return { outcome: "failed", ...failureOf(error) } as const;
    default:
      return unreachable(error);
  }
};

/** What is deleted: the file or the folder at `path`. */
export type DeleteTarget = { readonly kind: "file" | "folder"; readonly path: NotePath };

/** Why the folder called `name` was not deleted, or not all of it. */
const folderText = (name: string, { partly, failed: at, error }: FolderNotDeleted): string => {
  const failed = shownName(at);
  return match(error, {
    ChangedOutside: () =>
      t(partly ? deletingMessages.partlyChanging : deletingMessages.folderChanging, {
        name,
        failed,
      }),
    NotSaved: () =>
      t(partly ? deletingMessages.partlyUnsaved : deletingMessages.folderUnsaved, { name, failed }),
    VaultAccessFailed: () =>
      t(partly ? deletingMessages.partlyFailed : deletingMessages.folderFailed, { name, failed }),
    FolderNotEmpty: () =>
      t(partly ? deletingMessages.partlyNotEmpty : deletingMessages.folderNotEmpty, { name }),
  });
};

/** Says why `target` was not deleted, or not all of it; it stays until closed. */
const showNotDeleted = (
  notices: Notices,
  { kind, path }: DeleteTarget,
  error: DeleteFileError | DeleteFolderError,
) => {
  const name = kind === "folder" ? nameOf(path) : shownName(path);
  const text = match(error, {
    FileNotFound: (): string => t(deletingMessages.gone, { name }),
    ChangedOutside: () => t(deletingMessages.changing, { name }),
    NotSaved: () => t(deletingMessages.unsaved, { name }),
    VaultAccessFailed: () => t(deletingMessages.failed, { name }),
    FolderNotDeleted: (stopped) => folderText(name, stopped),
  });
  showClosableWarning(notices, `not-deleted:${path}`, text);
};

/**
 * Deletes a file or a folder of the open vault into `trash`, wherever it is
 * asked for. First every change typed is written, so what goes is the latest;
 * a pane (窗格) the note deleted is open in goes back to 「從左邊選一篇筆記。」,
 * or, for the daily note of a day, to that day, with no note yet.
 * What went is off the tree, the note list, the link suggestions and the
 * recent notes at once, and a notice says how it went. The vault is then
 * listed again either way: a deletion that stopped halfway shows there.
 * What is being renamed or moved is not deleted: a notice says so.
 * `onGone` is called just before the target goes off the tree: deleted, or
 * found gone outside Kushi.
 */
export const useDeleteEntry = (): ((
  trash: Trash,
  target: DeleteTarget,
  onGone?: () => void,
) => Promise<void>) => {
  const vault = useVault();
  const { autosaves, openNotes, leftNotes } = useSaving();
  const listing = useVaultListing();
  const notices = useNotices();
  const moves = useMoves();
  const panes = usePanes();
  const recorder = useRecorder();
  const settings = useVaultSettings();
  /** Has each pane that shows `file` by now, or its change history, show `item` in its place. */
  const showInstead = (file: NotePath, item: PaneItem) =>
    panes.change(
      (layout) =>
        panesOf(layout).reduce(
          (last, pane) => (fileAbout(shownIn(pane)) === file ? show(last, pane.id, item) : last),
          layout,
        ),
      { focusStays: focusIsOnRow(), byApp: true },
    );
  /** The day whose daily note the note at `path` is, if it is one. */
  const dayOf = (path: NotePath) => {
    const { dailyNotesFolder, subfolders } = settings.getSnapshot();
    const files = listing.files()?.targets ?? [];
    return dayOfDailyNote(
      path,
      dailyNotesFolder,
      subfolders,
      files.map((file) => file.path),
    );
  };
  return async (trash, target, onGone) => {
    const { kind, path } = target;
    if (isBeingMoved(moves.underWay(), path)) {
      showRenamingOff(notices, "underWay");
      return;
    }
    const day = kind === "file" ? dayOf(path) : undefined;
    /** The day to show in place of its note, once that is gone with no text typed meanwhile left in an editor. */
    let dayToShow: Day | undefined;
    /** The day's page would open its note again before that is off the listing, so it waits for that. */
    const closePage = (file: NotePath) => {
      leftNotes.forget(file);
      forgetCanvasPlace(vault.name, file);
      panes.deleted(file);
      if (day === undefined) showInstead(file, { kind: "start" });
      else dayToShow = day;
    };
    const operation = recorder.start("EntryDeleted");
    operation.step("save");
    await autosaves.flush();
    operation.step("delete");
    let files = 0;
    const deleting: Deleting = {
      vault: vaultIn(vault, operation.id),
      trash: {
        ...trash,
        putFile: (file) => {
          const putting = trash.putFile(file, operation.id);
          const count = (put: Awaited<typeof putting>) => {
            if (put._tag === "Ok") files += 1;
          };
          void putting.then(count, () => undefined);
          return putting;
        },
      },
      editorAt: openNotes.fileAt,
      composedAt: async (file) => openNotes.get(file)?.composed(),
      closedUnwritten: openNotes.hasUnwritten,
      // At once, not when a whole folder is done: nothing typed there is written any more.
      onDeleted: closePage,
    };
    const deleted = await (kind === "folder" ? deleteFolder : deleteOneFile)(deleting, path);
    operation.end({
      path: kind === "folder" ? folderPath(path) : fileAt(path),
      files,
      ...(deleted._tag === "Ok" ? { outcome: "deleted" } : recordedAs(deleted.error)),
    });
    if (deleted._tag === "Ok") {
      // Notes of the folder gone outside before their turn: their pages close too, unless changes are left in them.
      for (const open of filesOpenIn(panes.now())) {
        if (isWithin(open, path)) await openNotes.get(open)?.composed();
        const editor = openNotes.fileAt(open);
        if (!isWithin(open, path) || editor?.pending() === true) continue;
        editor?.deleted();
        closePage(open);
      }
    }
    if (deleted._tag === "Ok" || deleted.error._tag === "FileNotFound") {
      onGone?.();
      listing.removed(path);
    }
    if (dayToShow !== undefined) showInstead(path, { kind: "day", day: dayToShow });
    match(deleted, {
      Ok: () => {
        notices.dismiss(`not-deleted:${path}`);
        notices.show({
          key: `deleted:${path}`,
          tone: "info",
          text: trash.done(kind === "folder" ? nameOf(path) : shownName(path)),
        });
      },
      Err: ({ error }) => showNotDeleted(notices, target, error),
    });
    await listing.list(deleted._tag === "Ok" ? "own" : undefined);
  };
};
