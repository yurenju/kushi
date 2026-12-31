/**
 * Converting an image of the vault to WebP (轉成 WebP): the WebP is stored
 * beside it, the links to it rewritten as for a rename (`moveRewritingLinks`),
 * and only once every one of them is known to be written does the original go
 * to the trash. Stopped anywhere before that, both files are there, and every
 * link finds one.
 */
import { webpNameOf } from "@kushi/core/core/images/index.ts";
import { vaultFilesOf } from "@kushi/core/core/links/index.ts";
import {
  canOpen,
  ChangedOutside,
  childPath,
  type CreateFileError,
  type FileVersion,
  folderOf,
  isCanvas,
  isNote,
  matchKey,
  nameOf,
  nextFreeName,
  type NotePath,
  type ReadVersionError,
  sameVersion,
  type Vault,
  withoutEntry,
} from "@kushi/core/core/vault/index.ts";
import { type MovePlan, rewriteLinks } from "@kushi/core/editor/core/index.ts";
import {
  type AsyncResult,
  fail,
  gen,
  match,
  ok,
  panic,
  unreachable,
} from "@kushi/core/lib/result/index.ts";
import type { VaultAdapter } from "@kushi/core/sync/capabilities.ts";
import { failureOf, fileAt } from "@kushi/core/sync/diagnostics/index.ts";
import { adapterIn } from "../../adapters/remote-vault.ts";
import { t } from "../../lib/i18n/index.ts";
import { sentences } from "../joining.ts";
import { showClosableWarning, useNotices } from "../notice/notices.ts";
import { filesIn, useOpening, usePanes } from "../panes/panes.tsx";
import { useTaskStore } from "../tasks/task-store.ts";
import { useComingBack } from "./coming-back.ts";
import { convertingMessages } from "./converting.messages.ts";
import { useTrash } from "./deleting.ts";
import { ImageExcluded } from "./image-store.ts";
import { excludedPathsOf } from "./importing.ts";
import { notesToRead } from "./link-check.ts";
import { moveRewritingLinks } from "./link-rewriting.ts";
import { LINKS_NOTICE, progressShownIn, showRewritten } from "./moving.ts";
import type { OpenNotes } from "./open-notes.ts";
import { useRecorder } from "./recording.ts";
import { type RenamingOff, useRemoteStatus, whyRenamingOff } from "./remote-status.ts";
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

/** Every path the vault has something at, as last listed. */
export const pathsIn = (listing: Pick<VaultListing, "files" | "folders">): NotePath[] => [
  ...(listing.files()?.targets.map(({ path }) => path) ?? []),
  ...(listing.folders() ?? []),
];

/** Stores the WebP in a file of its own, if the original is still what was converted. */
const store = (
  vault: Vault,
  { path, version, webp }: ConvertedImage,
  taken: readonly NotePath[],
): AsyncResult<NotePath, ChangedOutside | ImageExcluded | CreateFileError | ReadVersionError> =>
  gen(async function* () {
    const [rules, content] = await Promise.all([excludedPathsOf(vault), webp.arrayBuffer()]);
    const now = yield* await vault.readVersion(path);
    if (!sameVersion(now, version)) return yield* fail(new ChangedOutside(path));
    const there = [...taken];
    for (;;) {
      const to = webpPathOf(path, there);
      if (rules.isExcluded(to, "file")) return yield* fail(new ImageExcluded());
      const made = await vault.createFile(to, new Uint8Array(content));
      if (made._tag === "Ok") return to;
      // Made by another meanwhile.
      if (made.error._tag !== "AlreadyExists") return yield* fail(made.error);
      there.push(to);
    }
  });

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
 * Which of the notes and canvases open, or closed with changes that could not
 * be written, still have links that `plan` changes: on screen, among those
 * changes, or in the file. The others were read back as they were written.
 */
const stillLinking = async (
  vault: Vault,
  plan: MovePlan,
  open: Pick<OpenNotes, "get" | "fileAt" | "unwrittenText">,
): Promise<readonly NotePath[]> => {
  const linking = await Promise.all(
    plan.after.targets.map(async ({ path }) => {
      const unwritten = open.unwrittenText(path);
      if (!canOpen(path) || (open.fileAt(path) === undefined && unwritten === undefined)) return [];
      const file = await vault.readNote(path);
      if (file._tag === "Err" && file.error._tag === "VaultAccessFailed") return [path];
      const texts = [
        unwritten,
        open.get(path)?.text(),
        file._tag === "Ok" ? file.value.text : undefined,
      ];
      const notes = texts.flatMap((text) => (text === undefined ? [] : [{ path, text }]));
      return rewriteLinks(plan, notes).length > 0 ? [path] : [];
    }),
  );
  return linking.flat();
};

const OFF = {
  offline: convertingMessages.whyOffline,
  firstSync: convertingMessages.whyFirstSync,
  unsynced: convertingMessages.whyUnsynced,
  unsyncedInside: convertingMessages.whyUnsynced,
} as const satisfies Record<RenamingOff, unknown>;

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

/**
 * Puts a converted image in place of the original, and says in a notice how
 * that went. `onReplaced` is told where it is once the original is in the
 * trash, just before that goes off the lists.
 */
export const useConvertImage = (): ((
  image: ConvertedImage,
  onReplaced?: (to: NotePath) => void,
) => Promise<void>) => {
  const vault = useVault();
  const capabilities = useCapabilities();
  const remote = useRemoteStatus(vault);
  const { autosaves, openNotes } = useSaving();
  const listing = useVaultListing();
  const comingBack = useComingBack();
  const tasks = useTaskStore();
  const notices = useNotices();
  const opening = useOpening();
  const recorder = useRecorder();
  const panes = usePanes();
  const trash = useTrash();
  return async (image, onReplaced) => {
    const from = image.path;
    const notConverted = (why: string) =>
      showClosableWarning(
        notices,
        `not-converted:${from}`,
        sentences(t(convertingMessages.notConverted, { name: nameOf(from) }), why),
      );
    const off = whyRenamingOff(remote, from);
    if (off !== undefined) {
      notConverted(t(OFF[off]));
      return;
    }
    const operation = recorder.start("ImageConverted");
    const about = { path: fileAt(from), bytes: image.webp.size };
    const adapter = adapterIn({ vault, capabilities }, operation.id);
    if (listing.provisional()) await listing.firstEnded;
    operation.step("save");
    await autosaves.flush();
    operation.step("store");
    const stored = await store(adapter.vault, image, pathsIn(listing));
    // Listed for the links to find it as they change, or for what is gone to be seen so.
    await listing.list();
    if (stored._tag === "Err") {
      const { error } = stored;
      operation.end({
        ...about,
        outcome: "failed",
        rewritten: 0,
        notRewritten: 0,
        ...failureOf(error),
      });
      notConverted(whyNot(error, from));
      return;
    }
    const to = stored.value;
    const name = nameOf(to);

    operation.step("links");
    const done = await moveRewritingLinks({
      vault: adapter.vault,
      // As before the new file was there: a link that would find it in place of another keeps that one.
      files: vaultFilesOf(withoutEntry(listing.tree() ?? [], to)),
      moves: new Map([[from, to]]),
      // The new file stands where it would have moved to.
      move: async () => ok(undefined),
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
    const moved = await tasks.moved(plan, new Map());
    const tasksWritten = tasks.getSnapshot().file.tasks.every(({ id }) => tasks.isSaved(id));
    const descriptions = tasksWritten ? moved : { rewritten: 0, left: true };
    // A word being composed holds the change to its note back.
    await Promise.all(
      plan.after.targets.map(({ path }) => openNotes.get(path)?.composed() ?? Promise.resolve()),
    );
    await autosaves.flush();
    const notRewritten = [
      ...new Set([...unwritten, ...(await stillLinking(adapter.vault, plan, openNotes))]),
    ];
    const counted = { rewritten, notRewritten: notRewritten.length };
    const ended = { ...about, to: fileAt(to), ...counted };
    /** Has what is on screen show the vault as it is now. */
    const showNow = async () => {
      await listing.list();
      // On screen as it was read, a canvas would still show the original.
      if (filesIn(panes.now()).some(isCanvas)) await comingBack.run();
    };

    if (notRewritten.length > 0 || descriptions?.left === true) {
      operation.end({ ...ended, outcome: "kept" });
      showRewritten(
        notices,
        { rewritten, rewrittenCanvases, notRewritten },
        descriptions,
        (path) => opening.open({ kind: "file", path }),
        t(convertingMessages.linksLeft, { name }),
      );
      await showNow();
      return;
    }

    operation.step("trash");
    const put = await trash.putFileAt(from, image.version, operation.id);
    const isGone = put._tag === "Err" && put.error._tag === "FileNotFound";
    operation.end(
      put._tag === "Ok"
        ? { ...ended, outcome: "converted" }
        : { ...ended, outcome: isGone ? "converted" : "kept", ...failureOf(put.error) },
    );
    switch (put._tag) {
      case "Ok":
        onReplaced?.(to);
        listing.removed(from);
        notices.show({
          key: LINKS_NOTICE,
          tone: "info",
          text: t(convertingMessages.converted, { name }),
        });
        break;
      case "Err":
        showClosableWarning(
          notices,
          LINKS_NOTICE,
          match(put.error, {
            ChangedOutside: () => t(convertingMessages.originalChanged, { name }),
            FileNotFound: () => t(convertingMessages.originalGone, { name }),
            VaultAccessFailed: () => t(convertingMessages.originalStays, { name }),
          }),
        );
        break;
      default:
        unreachable(put);
    }
    await showNow();
  };
};
