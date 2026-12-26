import { createContext, useContext } from "react";
import { type VaultFiles, vaultFilesOf } from "@kushi/core/core/links/index.ts";
import { type MainNotes, mainNotesIn } from "@kushi/core/core/tasks/index.ts";
import {
  filesIn,
  type FileVersion,
  foldersIn,
  type NotePath,
  type Vault,
  type VaultEntry,
  type VaultFile,
  visibleTree,
  withoutEntry,
} from "@kushi/core/core/vault/index.ts";
import { match, panic } from "@kushi/core/lib/result/index.ts";
import { nameOrder } from "./name-order.ts";

/**
 * The open vault as last listed, shared by everything that needs to know
 * what files it holds: the note list, the file tree and the link
 * suggestions (ADR 0006).
 * While it is first listed, it is as the vault was last known (`lastTree`),
 * where that is kept. It is listed when the vault opens, whenever Kushi adds a file or saves a
 * note only for the links a move rewrote, and whenever the person comes
 * back to Kushi; nothing else lists it, and reading it never reaches the
 * adapter.
 */
export type VaultListing = {
  /** The tree as the file tree shows it; undefined until there is a listing, or what it was last known to hold. */
  readonly tree: () => readonly VaultEntry[] | undefined;
  /** Every file, for the link suggestions; undefined as `tree` is. */
  readonly files: () => VaultFiles | undefined;
  /** Every file with when it was last modified and its version, for the note list; undefined as `tree` is. */
  readonly noteListFiles: () => readonly VaultFile[] | undefined;
  /** Every folder, those with no notes included, for the note list; undefined as `tree` is. */
  readonly folders: () => readonly NotePath[] | undefined;
  /** Which of the files are main notes (主筆記), by their folder: worked out once per listing. */
  readonly mainNotes: () => MainNotes;
  /**
   * Whether all this is only as the vault was last known, its first listing
   * not done yet: what is missing may be there all the same, so nothing
   * remembered is to be forgotten for it, nor said to be gone.
   */
  readonly provisional: () => boolean;
  /**
   * Resolves once the first listing ended, failed or not: what is about to
   * act on every file there waits for it while `provisional`.
   */
  readonly firstEnded: Promise<void>;
  /** Whether the vault could not be listed, and never was yet: there is at most what it was last known to hold. */
  readonly failed: () => boolean;
  /**
   * Calls `listener` each time a listing is done, and when what the vault was
   * last known to hold is there before the first is. Returns a function that unsubscribes.
   */
  readonly subscribe: (listener: () => void) => () => void;
  /**
   * Calls `listener` each time `noteListFiles`, `folders` or `failed` changes: a listing
   * is done, the first one failed, or Kushi wrote a note. Returns a function that unsubscribes.
   */
  readonly subscribeNoteListFiles: (listener: () => void) => () => void;
  /**
   * Kushi wrote the note at `path` at `at`, in milliseconds since the epoch, as `version`: those are its
   * modification time and version until a listing started later gives the
   * vault's own. Autosave writes every second or so while typing, so the
   * vault is not listed again for it.
   */
  readonly written: (path: NotePath, at: number, version: FileVersion) => void;
  /**
   * Kushi deleted what was at `path`, a file or a folder with all in it: it
   * is off every list at once, and a listing started before does not bring
   * it back.
   */
  readonly removed: (path: NotePath) => void;
  /**
   * Lists the vault again: when it opens, when the person comes back, and
   * when Kushi itself added or put back a file. A listing that fails keeps
   * the last one; one that ends after a later listing has is dropped.
   * Never rejects. `own` says it is only for a change Kushi made and the
   * lists show already (`removed`): nothing waits for it to know what others
   * changed (`outsideSeen`).
   */
  readonly list: (why?: "own") => Promise<void>;
  /**
   * Resolves once the last listing that may find what was changed outside
   * Kushi has ended, as the one on coming back: what must not miss that waits for it.
   */
  readonly outsideSeen: () => Promise<void>;
  /** Resolves once the last listing started has ended, for what is there to be known. */
  readonly settled: () => Promise<void>;
};

const NO_MAIN_NOTES = mainNotesIn([]);

export const createVaultListing = (vault: Vault): VaultListing => {
  let listed:
    | {
        readonly tree: readonly VaultEntry[];
        readonly files: VaultFiles;
        readonly noteListFiles: readonly VaultFile[];
        readonly folders: readonly NotePath[];
        readonly mainNotes: MainNotes;
      }
    | undefined;
  let failed = false;
  const { promise: firstEnded, resolve: endFirst } = Promise.withResolvers<void>();
  const listeners = new Set<() => void>();
  const noteListListeners = new Set<() => void>();
  let started = 0;
  let shown = 0;
  /** The notes Kushi wrote, each with when, its version, and the last listing started before it. */
  const writes = new Map<
    NotePath,
    { readonly at: number; readonly version: FileVersion; readonly during: number }
  >();
  /** What Kushi deleted, by its path, each with the last listing started before it. */
  const removals = new Map<NotePath, number>();
  /** `files` with the times and versions of the writes not listed yet. */
  const withWrites = (files: readonly VaultFile[]): readonly VaultFile[] =>
    files.map((file) => {
      const write = writes.get(file.path);
      return write === undefined ? file : { ...file, modifiedAt: write.at, version: write.version };
    });
  const show = (entries: readonly VaultEntry[]) => {
    const tree = visibleTree(entries, nameOrder());
    const files = filesIn(tree);
    listed = {
      tree,
      files: vaultFilesOf(entries),
      noteListFiles: withWrites(files),
      folders: foldersIn(tree),
      mainNotes: mainNotesIn(files.map(({ path }) => path)),
    };
    for (const listener of [...listeners, ...noteListListeners]) listener();
  };
  /** Shows the vault as it was last known, unless it has been listed by then. */
  const showLast = async () => {
    const last = await vault.lastTree?.();
    if (last !== undefined && listed === undefined) {
      show([...removals.keys()].reduce(withoutEntry, last));
    }
  };
  const listOnce = async () => {
    started += 1;
    const listing = started;
    if (listing === 1) void showLast();
    const result = await vault.listTree();
    if (listing < shown) return;
    match(result, {
      Ok: ({ value }) => {
        shown = listing;
        failed = false;
        for (const [path, { during }] of writes) if (during < listing) writes.delete(path);
        for (const [path, during] of removals) if (during < listing) removals.delete(path);
        show([...removals.keys()].reduce(withoutEntry, value));
      },
      // Nothing to list now; the last listing stays, if there is one.
      Err: () => {
        if (shown > 0 || failed) return;
        failed = true;
        for (const listener of noteListListeners) listener();
      },
    });
    endFirst();
  };
  let last = Promise.resolve();
  let lastOutside = last;
  const list = (why?: "own") => {
    last = listOnce();
    if (why !== "own") lastOutside = last;
    return last;
  };
  const addTo = (set: Set<() => void>) => (listener: () => void) => {
    set.add(listener);
    return () => set.delete(listener);
  };
  return {
    tree: () => listed?.tree,
    files: () => listed?.files,
    noteListFiles: () => listed?.noteListFiles,
    folders: () => listed?.folders,
    mainNotes: () => listed?.mainNotes ?? NO_MAIN_NOTES,
    provisional: () => listed !== undefined && shown === 0,
    firstEnded,
    failed: () => failed,
    subscribe: addTo(listeners),
    subscribeNoteListFiles: addTo(noteListListeners),
    written: (path, at, version) => {
      writes.set(path, { at, version, during: started });
      if (listed === undefined) return;
      listed = { ...listed, noteListFiles: withWrites(listed.noteListFiles) };
      for (const listener of noteListListeners) listener();
    },
    removed: (path) => {
      removals.set(path, started);
      if (listed !== undefined) show(withoutEntry(listed.tree, path));
    },
    list,
    settled: () => last,
    outsideSeen: () => lastOutside,
  };
};

/** The root route provides it along with the open vault. */
export const VaultListingContext = createContext<VaultListing | undefined>(undefined);

export const useVaultListing = (): VaultListing =>
  useContext(VaultListingContext) ?? panic("useVaultListing outside an open vault");
