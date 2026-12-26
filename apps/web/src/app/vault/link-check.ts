/** Finding the notes that link to files about to be deleted, while a dialog asks about it. */
import { useEffect, useState } from "react";
import { vaultFilesOf } from "@kushi/core/core/links/index.ts";
import {
  isNote,
  type NotePath,
  type VaultAccessFailed,
  type VaultFile,
} from "@kushi/core/core/vault/index.ts";
import { notesLinkingTo, type NoteToCheck } from "@kushi/core/editor/core/index.ts";
import type { AsyncResult } from "@kushi/core/lib/result/index.ts";
import type { VaultAdapter } from "@kushi/core/sync/capabilities.ts";
import { type Failure, failureOf } from "@kushi/core/sync/diagnostics/index.ts";
import { adapterIn } from "../../adapters/remote-vault.ts";
import { nameOrder } from "./name-order.ts";
import { readNotes } from "./reading-notes.ts";
import { useRecorder } from "./recording.ts";
import { useCapabilities, useVault } from "./vault-context.ts";
import { useVaultListing } from "./vault-listing.ts";

/** What the check found. */
type Found = {
  /** The notes that link there, in name order. */
  readonly notes: readonly NotePath[];
  /** How many notes could not be read: whether they link there is not known. */
  readonly unread: number;
};

/** Where the check is: reading the notes, or done. */
export type LinkCheck = { readonly _tag: "Checking" } | ({ readonly _tag: "Checked" } & Found);

const CHECKING: LinkCheck = { _tag: "Checking" };

/** How long the server's link index may take to answer, in milliseconds, before every note is read instead. */
const INDEX_TAKES_AT_MOST = 3000;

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
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLong = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), INDEX_TAKES_AT_MOST);
  });
  const asked: AsyncResult<readonly NotePath[], VaultAccessFailed> = mayLinkTo([...targets], notes);
  const told = await Promise.race([asked, tooLong]).finally(() => clearTimeout(timer));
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
 * The notes that link to any of the files at `targets`, those at `targets`
 * left out. Checked once, as the component mounts, against the vault as
 * listed then, or as the listing going on finds it, the first or one on
 * coming back; unmounting it stops the reading. Only the notes that may link there are read where the
 * server's link index tells which, else every note. Notes that cannot be
 * read are counted, so the check always ends and never passes them for
 * notes without links.
 */
export const useLinkCheck = (targets: readonly NotePath[]): LinkCheck => {
  const vault = useVault();
  const capabilities = useCapabilities();
  const listing = useVaultListing();
  const recorder = useRecorder();
  const [asked] = useState(() => new Set(targets));
  const [check, setCheck] = useState<LinkCheck>(CHECKING);
  useEffect(() => {
    const unmounted = new AbortController();
    const { signal } = unmounted;
    const operation = recorder.start("LinksChecked");
    const adapter = adapterIn({ vault, capabilities }, operation.id);
    let found: Found = { notes: [], unread: 0 };
    let notes: readonly VaultFile[] = [];
    let toRead: ToRead = { how: "reading", paths: [] };
    const end = (outcome: "checked" | "left" | "failed") =>
      operation.end({
        outcome,
        how: toRead.how,
        ...toRead.why,
        files: asked.size,
        notes: notes.length,
        toRead: toRead.paths.length,
        unread: found.unread,
        linking: found.notes.length,
      });
    const run = async () => {
      operation.step("list");
      // What another program just wrote may link there: the listing on coming back tells it changed.
      await listing.outsideSeen();
      // An empty folder: nothing can link into it.
      if (asked.size === 0) return;
      // Listed before anything in the tree can be deleted.
      const files = listing.files() ?? vaultFilesOf([]);
      notes = (listing.noteListFiles() ?? []).filter(
        ({ path }) => isNote(path) && !asked.has(path),
      );
      found = { notes: [], unread: notes.length };
      operation.step("index");
      toRead = await notesToRead(adapter, notes, asked);
      if (signal.aborted) return;
      operation.step("read");
      const read = await textsOf(adapter, toRead, signal);
      if (signal.aborted) return;
      found = {
        notes: notesLinkingTo(files, read.notes, asked).toSorted(nameOrder()),
        unread: read.unread,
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
  }, [vault, capabilities, listing, recorder, asked]);
  return check;
};
