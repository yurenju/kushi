/**
 * An image put in place of another in the open vault: converted to WebP
 * (轉成 WebP), or that undone or made again. The one that comes is put there
 * first, the links to the other rewritten as for a rename
 * (`moveRewritingLinks`), and only once nothing is known to use the other any
 * more (`findStillUsing`), on the server as well where there is one, does it
 * go to the trash. Stopped anywhere before that, both files are there, and
 * every link finds one.
 */
import { vaultFilesOf } from "@kushi/core/core/links/index.ts";
import { taskStorePath } from "@kushi/core/core/tasks/index.ts";
import {
  canOpen,
  type ChangedOutside,
  type CreateFileError,
  type FileVersion,
  isCanvas,
  isNote,
  nfc,
  type NotePath,
  type ReadVersionError,
  type RestoreFileError,
  type TrashFileError,
  type Vault,
  withoutEntry,
} from "@kushi/core/core/vault/index.ts";
import { type AsyncResult, ok, panic } from "@kushi/core/lib/result/index.ts";
import type { Capabilities, DescriptionsMoved, VaultAdapter } from "@kushi/core/sync/index.ts";
import { type DiagnosticId, failureOf, fileAt } from "@kushi/core/sync/diagnostics/index.ts";
import { adapterIn } from "@kushi/core/sync/remote-sync.ts";
import { remoteOf } from "../../adapters/remote-vault.ts";
import type { Notices } from "../notice/notices.ts";
import { filesIn, usePanes } from "../panes/panes.tsx";
import type { TaskStore } from "../tasks/task-store.ts";
import type { useComingBack } from "./coming-back.ts";
import type { InTrash, Trash } from "./deleting.ts";
import type { ImageExcluded } from "./image-store.ts";
import { notesToRead } from "./link-check.ts";
import { moveRewritingLinks, type Rewritten } from "./link-rewriting.ts";
import { progressShownIn } from "./moving.ts";
import type { OpenNotes } from "./open-notes.ts";
import type { useRecorder } from "./recording.ts";
import type { Saving } from "./saving-context.ts";
import { findStillUsing } from "./still-using.ts";
import type { VaultListing } from "./vault-listing.ts";

/** What of the open vault replacing an image works with. */
export type ReplacingIn = Pick<Saving, "autosaves" | "openNotes" | "leftNotes"> & {
  readonly vault: Vault;
  readonly capabilities: Capabilities;
  readonly listing: VaultListing;
  readonly tasks: TaskStore;
  readonly trash: Trash;
  readonly notices: Notices;
  readonly recorder: ReturnType<typeof useRecorder>;
  readonly panes: ReturnType<typeof usePanes>;
  readonly comingBack: ReturnType<typeof useComingBack>;
};

/** Why the other could not be put there. */
type PlaceError =
  | ChangedOutside
  | ImageExcluded
  | CreateFileError
  | ReadVersionError
  | RestoreFileError;

/** One image to put in place of another. */
export type Replacement<E extends PlaceError> = {
  /** The one that goes, and the version it goes at: changed since, it stays. */
  readonly from: NotePath;
  readonly version: FileVersion;
  /** Puts the other there; nothing has changed when it fails. */
  readonly place: (
    vault: Vault,
    operation: DiagnosticId | undefined,
  ) => AsyncResult<{ readonly path: NotePath; readonly version: FileVersion }, E>;
  /** Called just before the links are rewritten in the notes open. */
  readonly onRewriting?: () => Promise<void>;
  /** What the Diagnostic Log (診斷紀錄) says of it. */
  readonly about: { readonly way?: "undo" | "redo"; readonly bytes: number };
};

/** What became of the image replaced: in the trash, or left where it was, and why. */
export type Left =
  | { readonly _tag: "InTrash"; readonly inTrash: InTrash }
  | ({ readonly _tag: "MayBeUsed"; readonly descriptions: DescriptionsMoved } & Pick<
      Rewritten,
      "rewritten" | "rewrittenCanvases" | "notRewritten"
    >)
  /** The new file or the changed links did not get to the server. */
  | { readonly _tag: "NotOnServer" }
  | { readonly _tag: "NotTrashed"; readonly error: TrashFileError };

export type Replaced<E> =
  /** Nothing changed: the server could not be reached. */
  | { readonly _tag: "NotReached" }
  /** Nothing changed: the other could not be put there. */
  | { readonly _tag: "NotPlaced"; readonly error: E }
  | {
      readonly _tag: "Replaced";
      readonly to: NotePath;
      readonly version: FileVersion;
      readonly left: Left;
    };

/**
 * The notes and canvases that may hold a link to one of `targets`: those the
 * server's link index tells of, where the vault has one, every canvas, and
 * what is open, which may have links not saved yet.
 */
const mayLinkTo = async (
  adapter: VaultAdapter,
  listing: VaultListing,
  targets: readonly NotePath[],
  open: Pick<OpenNotes, "fileAt">,
): Promise<readonly NotePath[]> => {
  const files = (listing.noteListFiles() ?? []).filter(({ path }) => canOpen(path));
  const notes = files.filter(({ path }) => isNote(path));
  const { paths } = await notesToRead(adapter, notes, new Set(targets));
  const others = files.flatMap(({ path }) =>
    isCanvas(path) || open.fileAt(path) !== undefined ? [path] : [],
  );
  return [...new Set([...paths, ...others])];
};

/**
 * Replaces an image. `onEnded` is told how that went, before what is on
 * screen shows the vault as it is then.
 */
export const replaceImage = async <E extends PlaceError>(
  parts: ReplacingIn,
  { from, version, place, onRewriting, about: logged }: Replacement<E>,
  onEnded: (replaced: Replaced<E>) => void,
): Promise<void> => {
  const { vault, capabilities, autosaves, openNotes, leftNotes, listing, tasks, notices } = parts;
  const server = remoteOf(vault);
  const operation = parts.recorder.start("ImageConverted");
  const about = { ...logged, path: fileAt(from) };
  const adapter = adapterIn({ vault, capabilities }, operation.id);
  if (listing.provisional()) await listing.firstEnded;
  operation.step("save");
  await autosaves.flush();
  // In line with the server first, as before a rename there: what other devices linked is rewritten too.
  const before = await server?.settle([from]);
  const notDone = { ...about, outcome: "failed", rewritten: 0, notRewritten: 0 } as const;
  if (before?.reached === false) {
    operation.end({ ...notDone, why: "offline" });
    onEnded({ _tag: "NotReached" });
    return;
  }
  if (before !== undefined) await listing.list();
  operation.step("store");
  const placed = await place(adapter.vault, operation.id);
  // Listed for the links to find it as they change, or for what is gone to be seen so.
  await listing.list();
  if (placed._tag === "Err") {
    operation.end({ ...notDone, ...failureOf(placed.error) });
    onEnded({ _tag: "NotPlaced", error: placed.error });
    return;
  }
  const to = placed.value.path;

  operation.step("links");
  const done = await moveRewritingLinks({
    vault: adapter.vault,
    // As before the new file was there: a link that would find it in place of another keeps that one.
    files: vaultFilesOf(withoutEntry(listing.tree() ?? [], to)),
    moves: new Map([[from, to]]),
    // The new file stands where it would have moved to.
    move: async () => {
      await onRewriting?.();
      return ok(undefined);
    },
    mayLink: await mayLinkTo(adapter, listing, [from, to], openNotes),
    open: openNotes,
    onProgress: progressShownIn(notices),
  });
  const {
    plan,
    rewritten,
    rewrittenCanvases,
    notRewritten: unwritten,
  } = done._tag === "Ok" ? done.value : panic("rewriting links failed with nothing to move");
  leftNotes.linksMoved(plan);
  const moved = await tasks.moved(plan, new Map());
  const tasksWritten = tasks.getSnapshot().file.tasks.every(({ id }) => tasks.isSaved(id));
  const descriptions = tasksWritten ? moved : { rewritten: 0, left: true };
  // A word being composed holds the change to its note back.
  await Promise.all(
    plan.after.targets.map(({ path }) => openNotes.get(path)?.composed() ?? Promise.resolve()),
  );
  await autosaves.flush();
  operation.step("check");
  const settled = await server?.settle([from]);
  await listing.list();
  const using = await findStillUsing(adapter.vault, { from, to }, settled, {
    listing,
    openNotes,
    tasks,
  });
  const notRewritten = [...new Set([...unwritten, ...using.files])];
  const tasksLeft = descriptions?.left === true || using.tasks;
  // Gone from the server before these are there, the old one would leave links without an image on other devices.
  const isThere =
    settled === undefined ||
    (settled.reached &&
      ![...settled.apart].some((path) => nfc(path) === nfc(to) || path === taskStorePath));
  const ended = { ...about, to: fileAt(to), rewritten, notRewritten: notRewritten.length };

  const leave = async (): Promise<Left> => {
    if (notRewritten.length > 0 || tasksLeft) {
      operation.end({
        ...ended,
        outcome: "kept",
        why: notRewritten.length > 0 ? "links" : "tasks",
      });
      return {
        _tag: "MayBeUsed",
        rewritten,
        rewrittenCanvases,
        notRewritten,
        descriptions: { rewritten: descriptions?.rewritten ?? 0, left: tasksLeft },
      };
    }
    if (!isThere) {
      operation.end({ ...ended, outcome: "kept", why: "notOnServer" });
      return { _tag: "NotOnServer" };
    }
    operation.step("trash");
    const put = await parts.trash.putFileAt(from, version, operation.id);
    if (put._tag === "Ok") {
      operation.end({ ...ended, outcome: "converted" });
      return { _tag: "InTrash", inTrash: put.value };
    }
    const isGone = put.error._tag === "FileNotFound";
    operation.end({
      ...ended,
      outcome: isGone ? "converted" : "kept",
      ...failureOf(put.error),
    });
    return { _tag: "NotTrashed", error: put.error };
  };
  onEnded({ _tag: "Replaced", to, version: placed.value.version, left: await leave() });
  await listing.list();
  // On screen as it was read, a canvas would still show the old one.
  if (filesIn(parts.panes.now()).some(isCanvas)) await parts.comingBack.run();
};
