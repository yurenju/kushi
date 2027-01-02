import { createContext, useContext } from "react";
import { type ModifiedTimes, type VaultFiles, vaultFilesOf } from "@kushi/core/core/links/index.ts";
import { type MainNotes, mainNotesIn } from "@kushi/core/core/tasks/index.ts";
import {
  filesIn,
  type FileVersion,
  foldersIn,
  isWithin,
  movedAlong,
  nameOf,
  type NotePath,
  type Vault,
  type VaultEntry,
  type VaultFile,
  visibleTree,
  withAdded,
  withMoved,
  withoutEntry,
} from "@kushi/core/core/vault/index.ts";
import { match, panic } from "@kushi/core/lib/result/index.ts";
import type { ListedVault } from "@kushi/core/workflows/listed-files.ts";
import { nameOrder } from "./name-order.ts";

/**
 * The open vault as last listed, shared by everything that needs to know
 * what files it holds: the note list, the file tree and the link
 * suggestions (ADR 0006).
 * While it is first listed, it is as the vault was last known (`lastTree`),
 * where that is kept. It is listed when the vault opens, whenever Kushi adds a file (one `added` is there before that) or saves a
 * note only for the links a move rewrote, and whenever the person comes
 * back to Kushi; nothing else lists it, and reading it never reaches the
 * adapter.
 */
export type VaultListing = ListedVault & {
  /** When Kushi wrote files since they were listed, by their paths: later than `files` has them. */
  readonly writtenSince: () => ModifiedTimes;
  /** When every file was last modified as known now, those not known left out: for a list to keep its order by while it is open. */
  readonly modifiedNow: () => ModifiedTimes;
  /**
   * What notes said for their titles (筆記標題) when they were listed, by
   * their paths: null for nothing, those the vault cannot tell left out.
   * Worked out once per listing.
   */
  readonly titles: () => ReadonlyMap<NotePath, string | null>;
  /**
   * How many listings were started, and which of them is the one shown:
   * what became known since that one began may not be in it.
   */
  readonly listings: () => { readonly started: number; readonly shown: number };
  /** Which of the files are main notes (主筆記), by their folder: worked out once per listing. */
  readonly mainNotes: () => MainNotes;
  /**
   * Calls `listener` each time `noteListFiles`, `folders` or `failed` changes: a listing
   * is done, the first one failed, or Kushi wrote a note. Returns a function that unsubscribes.
   */
  readonly subscribeNoteListFiles: (listener: () => void) => () => void;
  /**
   * Kushi deleted what was at `path`, a file or a folder with all in it: it
   * is off every list at once, and a listing started before does not bring
   * it back.
   */
  readonly removed: (path: NotePath) => void;
  /**
   * Kushi moved what was at `from`, a file or a folder with all in it, to
   * `to`: every list has it there at once, and a listing started before does
   * not put it back.
   */
  readonly moved: (from: NotePath, to: NotePath) => void;
  /**
   * Resolves once the last listing that may find what was changed outside
   * Kushi has ended, as the one on coming back: what must not miss that waits for it.
   */
  readonly outsideSeen: () => Promise<void>;
  /** Resolves once the last listing started has ended, for what is there to be known. */
  readonly settled: () => Promise<void>;
};

const NO_MAIN_NOTES = mainNotesIn([]);
const NO_TITLES: ReadonlyMap<NotePath, string | null> = new Map();

export const createVaultListing = (vault: Vault): VaultListing => {
  let listed:
    | {
        readonly tree: readonly VaultEntry[];
        readonly files: VaultFiles;
        readonly noteListFiles: readonly VaultFile[];
        readonly folders: readonly NotePath[];
        readonly mainNotes: MainNotes;
        readonly titles: ReadonlyMap<NotePath, string | null>;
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
  /** What Kushi moved, oldest first, each with the last listing started before it. */
  let moves: readonly {
    readonly from: NotePath;
    readonly to: NotePath;
    readonly during: number;
  }[] = [];
  /** The files Kushi made, where they are now, each with the last listing started before it. */
  const additions = new Map<NotePath, { readonly file: VaultFile; readonly during: number }>();
  /** `entries`, listed before some of what Kushi moved, deleted and made, as they are since. */
  const sinceListed = (entries: readonly VaultEntry[]): readonly VaultEntry[] => {
    const moved = moves.reduce((tree, { from, to }) => withMoved(tree, from, to), entries);
    const left = [...removals.keys()].reduce(withoutEntry, moved);
    return [...additions.values()].reduce((tree, { file }) => withAdded(tree, file), left);
  };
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
      titles: new Map(
        files.flatMap(({ path, title }) => (title === undefined ? [] : [[path, title] as const])),
      ),
    };
    for (const listener of [...listeners, ...noteListListeners]) listener();
  };
  /** Shows the vault as it was last known, unless it has been listed by then. */
  const showLast = async () => {
    const last = await vault.lastTree?.();
    if (last !== undefined && listed === undefined) {
      show(sinceListed(last));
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
        for (const [path, { during }] of additions) if (during < listing) additions.delete(path);
        moves = moves.filter(({ during }) => during >= listing);
        show(sinceListed(value));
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
    titles: () => listed?.titles ?? NO_TITLES,
    listings: () => ({ started, shown }),
    writtenSince: () => new Map([...writes].map(([path, { at }]) => [path, at])),
    modifiedNow: () =>
      new Map(
        listed?.noteListFiles.flatMap(({ path, modifiedAt }) =>
          modifiedAt === undefined ? [] : [[path, modifiedAt] as const],
        ),
      ),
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
    added: (file) => {
      additions.set(file.path, { file, during: started });
      if (listed !== undefined) show(withAdded(listed.tree, file));
    },
    removed: (path) => {
      removals.set(path, started);
      for (const made of [...additions.keys()]) if (isWithin(made, path)) additions.delete(made);
      if (listed !== undefined) show(withoutEntry(listed.tree, path));
    },
    moved: (from, to) => {
      moves = [...moves, { from, to, during: started }];
      // What was deleted there before is not what is there now.
      for (const path of [...removals.keys()]) if (isWithin(path, to)) removals.delete(path);
      for (const [path, during] of [...removals]) {
        if (!isWithin(path, from)) continue;
        removals.delete(path);
        removals.set(movedAlong(path, from, to), during);
      }
      for (const [path, { file, during }] of [...additions]) {
        if (!isWithin(path, from)) continue;
        const now = movedAlong(path, from, to);
        additions.delete(path);
        additions.set(now, { file: { ...file, path: now, name: nameOf(now) }, during });
      }
      for (const [path, write] of [...writes]) {
        if (!isWithin(path, from)) continue;
        writes.delete(path);
        writes.set(movedAlong(path, from, to), write);
      }
      if (listed !== undefined) show(withMoved(listed.tree, from, to));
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
