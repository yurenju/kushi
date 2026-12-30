/** Finding what uses files about to be deleted, notes, canvases (白板) and tasks, while a dialog asks about it. */
import { useEffect, useState } from "react";
import { vaultFilesOf } from "@kushi/core/core/links/index.ts";
import {
  isCanvas,
  isNote,
  type NotePath,
  type VaultAccessFailed,
  type VaultFile,
} from "@kushi/core/core/vault/index.ts";
import { notesLinkingTo, type NoteToCheck, type TaskUsing } from "@kushi/core/editor/core/index.ts";
import { type AsyncResult, panic } from "@kushi/core/lib/result/index.ts";
import type { VaultAdapter } from "@kushi/core/sync/capabilities.ts";
import { type Failure, failureOf } from "@kushi/core/sync/diagnostics/index.ts";
import { adapterIn } from "../../adapters/remote-vault.ts";
import { nameOrder } from "./name-order.ts";
import { readNotes } from "./reading-notes.ts";
import { useRecorder } from "./recording.ts";
import { useSaving } from "./saving-context.ts";
import {
  type CanvasesFound,
  findCanvasesUsing,
  findPublished,
  findTasksUsing,
  inTime,
  type PublishedFound,
} from "./used-by.ts";
import { useTaskStore } from "../tasks/task-store.ts";
import { useCapabilities, useVault } from "./vault-context.ts";
import { useVaultListing } from "./vault-listing.ts";

/** What the check found among the notes. */
type NotesFound = {
  /** The notes that link there, in name order. */
  readonly linking: readonly NotePath[];
  /** How many notes could not be read: whether they link there is not known. */
  readonly unread: number;
};

/** What the check found. */
export type Found = {
  /** Undefined when the tasks could not be read: whether any uses it is not known. */
  readonly tasks: readonly TaskUsing[] | undefined;
  readonly notes: NotesFound;
  /** Those that use it in name order. */
  readonly canvases: CanvasesFound;
  /** Of the files themselves: those published (發布). */
  readonly published: PublishedFound;
};

/** Where the check is: reading, or done. */
export type LinkCheck = { readonly _tag: "Checking" } | ({ readonly _tag: "Checked" } & Found);

const CHECKING: LinkCheck = { _tag: "Checking" };

/** The notes to read to know which of `notes` link to `targets`, and how that was told. */
type ToRead = {
  readonly how: "index" | "reading";
  readonly paths: readonly NotePath[];
  /** Why the index could not be asked, if it was tried. */
  readonly why?: Failure;
};

/**
 * Asks the server's link index (連結索引) which of `notes` may link to
 * `targets`, where the vault has it (`mayLinkTo`). All of `notes` when it
 * has not, cannot tell, or takes too long: a server that does not answer
 * must not keep the files from being deleted.
 */
const notesToRead = async (
  { capabilities: { mayLinkTo } }: VaultAdapter,
  notes: readonly VaultFile[],
  targets: ReadonlySet<NotePath>,
): Promise<ToRead> => {
  const all = notes.map(({ path }) => path);
  if (mayLinkTo === undefined || all.length === 0) return { how: "reading", paths: all };
  const asked: AsyncResult<readonly NotePath[], VaultAccessFailed> = mayLinkTo([...targets], notes);
  const told = await inTime(asked);
  if (told === undefined) return { how: "reading", paths: all };
  return told._tag === "Ok"
    ? { how: "index", paths: told.value }
    : { how: "reading", paths: all, why: failureOf(told.error) };
};

/** The text of the notes at `paths`, and how many could not be read: in one request where the index told of them. */
const textsOf = async (
  { vault, capabilities: { readMany } }: VaultAdapter,
  { how, paths }: ToRead,
  signal: AbortSignal,
): Promise<{ readonly notes: readonly NoteToCheck[]; readonly unread: number }> => {
  if (how === "index" && readMany !== undefined && paths.length > 0) {
    const read = await readMany(paths);
    if (read._tag === "Ok") {
      return { notes: read.value.notes, unread: read.value.notDownloaded.length };
    }
  }
  const { notes, unread } = await readNotes(vault, paths, { signal });
  return { notes, unread: unread.length };
};

/**
 * What uses any of the files at `targets`, or `folder`, the folder that goes
 * with them: the tasks, and the notes and canvases but those at `targets`. Checked once, as the component mounts, against the vault as
 * listed then, or as the listing going on finds it, the first or one on
 * coming back; unmounting it stops the reading. Only the notes that may link there are read where the
 * server's link index tells which, else every note; every canvas is. What cannot be
 * read is counted, so the check always ends and never passes it for
 * one that does not use them.
 */
export const useLinkCheck = ({
  targets,
  folder,
}: {
  readonly targets: readonly NotePath[];
  readonly folder: NotePath | undefined;
}): LinkCheck => {
  const vault = useVault();
  const capabilities = useCapabilities();
  const listing = useVaultListing();
  const recorder = useRecorder();
  const { openNotes } = useSaving();
  const tasks = useTaskStore();
  const [{ asked, askedFolder }] = useState(() => ({
    asked: new Set(targets),
    askedFolder: folder,
  }));
  const [check, setCheck] = useState<LinkCheck>(CHECKING);
  useEffect(() => {
    const unmounted = new AbortController();
    const { signal } = unmounted;
    const operation = recorder.start("LinksChecked");
    const adapter = adapterIn({ vault, capabilities }, operation.id);
    let found: Found = {
      tasks: undefined,
      notes: { linking: [], unread: 0 },
      canvases: { using: [], unread: 0 },
      published: { notes: [], unread: 0, canTakeDown: false },
    };
    let notes: readonly VaultFile[] = [];
    let canvases: readonly NotePath[] = [];
    let toRead: ToRead = { how: "reading", paths: [] };
    const end = (outcome: "checked" | "left" | "failed") =>
      operation.end({
        outcome,
        how: toRead.how,
        ...toRead.why,
        files: asked.size,
        notes: notes.length,
        toRead: toRead.paths.length,
        unread: found.notes.unread,
        linking: found.notes.linking.length,
        canvases: canvases.length,
        unreadCanvases: found.canvases.unread,
        usingCanvases: found.canvases.using.length,
        ...(found.tasks === undefined ? {} : { usingTasks: found.tasks.length }),
      });
    const run = async () => {
      operation.step("list");
      // What another program just wrote may link there: the listing on coming back tells it changed.
      await listing.outsideSeen();
      // Listed before anything in the tree can be deleted.
      const files = listing.files() ?? vaultFilesOf([]);
      const findingTasks = findTasksUsing(tasks, listing, files, {
        targets: asked,
        folder: askedFolder,
      });
      // An empty folder: nothing can link into it.
      if (asked.size === 0) {
        found = { ...found, tasks: await findingTasks };
        return;
      }
      const others = (listing.noteListFiles() ?? []).filter(({ path }) => !asked.has(path));
      notes = others.filter(({ path }) => isNote(path));
      canvases = others.flatMap(({ path }) => (isCanvas(path) ? [path] : []));
      found = {
        ...found,
        notes: { linking: [], unread: notes.length },
        canvases: { using: [], unread: canvases.length },
      };
      const findingOthers = Promise.all([
        findingTasks,
        findCanvasesUsing(adapter.vault, canvases, asked, { files, openNotes, signal }),
        findPublished(
          adapter.vault,
          { targets: asked, inside: askedFolder ?? [...asked][0] ?? panic("no file to delete") },
          { openNotes, signal },
        ),
      ]);
      // Awaited last: until then a defect in it is not to be taken for one nobody handles.
      findingOthers.catch(() => undefined);
      operation.step("index");
      toRead = await notesToRead(adapter, notes, asked);
      if (signal.aborted) return;
      operation.step("read");
      const read = await textsOf(adapter, toRead, signal);
      if (signal.aborted) return;
      found = {
        ...found,
        notes: {
          linking: notesLinkingTo(files, read.notes, asked).toSorted(nameOrder()),
          unread: read.unread,
        },
      };
      operation.step("others");
      const [tasksFound, canvasesFound, published] = await findingOthers;
      if (signal.aborted) return;
      found = {
        ...found,
        tasks: tasksFound,
        canvases: {
          using: canvasesFound.using.toSorted(nameOrder()),
          unread: canvasesFound.unread,
        },
        published: { ...published, notes: published.notes.toSorted(nameOrder()) },
      };
    };
    // Even a defect ends the check, with nothing checked: it must not leave the files impossible to delete.
    const ended = (outcome: "checked" | "failed") => {
      if (signal.aborted) return;
      end(outcome);
      setCheck({ _tag: "Checked", ...found });
    };
    // A defect is still told of as the exception it is: the first of these rejects with it.
    const running = run();
    void running.then(() => ended("checked"));
    void running.catch(() => ended("failed"));
    return () => {
      unmounted.abort();
      end("left");
    };
  }, [vault, capabilities, listing, recorder, openNotes, tasks, asked, askedFolder]);
  return check;
};
