/**
 * Whether anything still uses a file, asked once its links were rewritten
 * and before it goes to the trash. Unlike the check a dialog makes
 * (link-check.ts), which tells the person what it knows, this one holds the
 * file back for whatever it cannot be sure of.
 */
import { vaultFilesOf } from "@kushi/core/core/links/index.ts";
import {
  canOpen,
  isCanvas,
  isInDotEntry,
  isNote,
  nameOf,
  nfc,
  type NotePath,
  type Vault,
} from "@kushi/core/core/vault/index.ts";
import { notesLinkingTo } from "@kushi/core/editor/core/index.ts";
import { decodeUtf8Loosely } from "@kushi/core/lib/utf8/index.ts";
import type { Settled } from "../../adapters/remote-vault.ts";
import type { TaskStore } from "../tasks/task-store.ts";
import type { OpenNote, OpenNotes } from "./open-notes.ts";
import { readNotes } from "./reading-notes.ts";
import { findCanvasesUsing, findTasksUsing } from "./used-by.ts";
import type { VaultListing } from "./vault-listing.ts";

type StillUsing = {
  /** The notes and canvases that use it, or may: not read, or not alike here and on the server. */
  readonly files: readonly NotePath[];
  /** How many canvases could not be read, or are damaged: whether they use it is not known. */
  readonly unreadCanvases: number;
  /** Whether a task uses it, or the tasks are not known. */
  readonly tasks: boolean;
};

/** Which of `paths`, notes that are not UTF-8 and so have no links Kushi can read, may name a file of `target`'s kind. */
const mayName = async (vault: Vault, paths: readonly NotePath[], target: NotePath) => {
  const name = nameOf(target).toLowerCase();
  const extension = name.slice(name.lastIndexOf("."));
  const looked = await Promise.all(
    paths.map(async (path) => {
      const read = await vault.readBytes(path);
      const says = read._tag === "Err" || decodeUtf8Loosely(read.value).toLowerCase();
      return says === true || says.includes(extension) ? [path] : [];
    }),
  );
  return looked.flat();
};

/** Which of `canvases`, not on the server as they are here, name `to`: just rewritten to it, they still name the old file there. */
const rewrittenHere = async (vault: Vault, canvases: readonly NotePath[], to: NotePath) => {
  const { notes, unread } = await readNotes(vault, canvases);
  return [
    ...unread,
    ...notes.flatMap(({ path, text }) => (text.includes(nameOf(to)) ? [path] : [])),
  ];
};

/**
 * What still uses the file at `from`, whose links now go to `to`, in the vault as listed now: in the
 * files, on screen, and among changes that could not be written. With
 * `settled`, how this device and the server were put in line just before,
 * only the notes the server's link index names are read, and those it names
 * that this device does not have as the server does count as using it.
 */
export const findStillUsing = async (
  vault: Vault,
  { from: target, to }: { readonly from: NotePath; readonly to: NotePath },
  settled: Settled | undefined,
  {
    listing,
    openNotes,
    tasks,
  }: {
    readonly listing: VaultListing;
    readonly openNotes: Pick<OpenNotes, "canvasAt" | "unwrittenText"> & {
      readonly get: (path: NotePath) => Pick<OpenNote, "text"> | undefined;
    };
    readonly tasks: TaskStore;
  },
): Promise<StillUsing> => {
  const files = listing.files() ?? vaultFilesOf([]);
  const targets = new Set([target]);
  const listed = (listing.noteListFiles() ?? []).flatMap(({ path }) =>
    canOpen(path) ? [path] : [],
  );
  const here = new Set(listed.map(nfc));
  const named = settled?.linking && new Set(settled.linking.map(nfc));
  const unlike = new Set([...(settled?.apart ?? [])].map(nfc));
  const isApart = (path: NotePath) => !here.has(nfc(path)) || unlike.has(nfc(path));
  const left = [...(settled?.apart ?? [])];
  // The index tells of notes only: a canvas that is on the server alone may use it.
  const apart = [
    ...(settled?.linking ?? []).filter(isApart),
    ...left.filter((path) =>
      isCanvas(path) ? !here.has(nfc(path)) : named === undefined && isNote(path),
    ),
  ].filter((path) => !isInDotEntry(path));
  const canvasesApart = listed.filter((path) => isCanvas(path) && unlike.has(nfc(path)));

  const notes = listed.filter(isNote);
  const {
    notes: read,
    unread,
    notText,
  } = await readNotes(
    vault,
    named === undefined ? notes : notes.filter((path) => named.has(nfc(path))),
  );
  const onScreen = notes.flatMap((path) =>
    [openNotes.get(path)?.text(), openNotes.unwrittenText(path)].flatMap((text) =>
      text === undefined ? [] : [{ path, text }],
    ),
  );
  const [canvases, inTasks, loosely, onlyHere] = await Promise.all([
    findCanvasesUsing(vault, listed.filter(isCanvas), targets, {
      files,
      openNotes,
      signal: new AbortController().signal,
    }),
    findTasksUsing(tasks, listing, files, { targets, folder: undefined }),
    mayName(vault, notText, target),
    rewrittenHere(vault, canvasesApart, to),
  ]);
  return {
    files: [
      ...new Set([
        ...apart,
        ...unread,
        ...loosely,
        ...onlyHere,
        ...notesLinkingTo(files, [...read, ...onScreen], targets),
        ...canvases.using,
      ]),
    ],
    unreadCanvases: canvases.unread,
    tasks: inTasks === undefined || inTasks.length > 0,
  };
};
