/**
 * The texts of notes shown inside something else: on the cards (卡片) of a
 * canvas (白板), and where another note embeds them (嵌入).
 */
import type { NotePath, Vault } from "@kushi/core/core/vault/index.ts";
import type { Capabilities } from "@kushi/core/sync/capabilities.ts";
import { onReachedAgain } from "@kushi/core/sync/remote-sync.ts";
import { createListedVersions, createNoteReads, type NoteOutcome } from "./note-reads.ts";
import type { OpenNotes } from "./open-notes.ts";
import type { ListedVersions, ReadsByVersion } from "./reads-by-version.ts";
import type { VaultListing } from "./vault-listing.ts";

export type NoteTexts = {
  /** Follows the vault, from now on. Returns a function that stops it. */
  readonly start: () => () => void;
  /**
   * What came of reading the note at `path`, or what is typed in it and not
   * written yet; undefined until it was read. The same object until that changes.
   */
  readonly of: (path: NotePath) => NoteOutcome | undefined;
  /** Calls `listener` when that changes. Returns a function that unsubscribes. */
  readonly subscribe: (path: NotePath, listener: () => void) => () => void;
  /** Reads what is wanted by now. */
  readonly readWanted: () => void;
  /** The version of each file as last listed. */
  readonly listed: () => ListedVersions;
};

/** The texts of the notes `wanted`, each read again only for another version of it. */
export const createNoteTexts = (options: {
  readonly vault: Vault;
  readonly capabilities: Capabilities;
  readonly listing: VaultListing;
  readonly openNotes: Pick<OpenNotes, "get" | "unwrittenText" | "subscribe">;
  readonly wanted: () => Iterable<NotePath>;
  /** Whether what is typed in a note open elsewhere is told as it is typed, not only once it is written. */
  readonly followsTyping: boolean;
  /** Told of the text of each note read (`NoteTitles.noteRead`). */
  readonly noteRead?: (path: NotePath, text: string) => void;
}): NoteTexts => {
  const { vault, capabilities, listing, openNotes, wanted } = options;
  const listed = createListedVersions(listing);
  const listeners = new Map<NotePath, Set<() => void>>();
  /** What was typed in each note and not read back since. */
  const typed = new Map<NotePath, NoteOutcome & { readonly _tag: "Read" }>();
  /** The notes just read again, before anyone is told. */
  const readAgain = new Set<NotePath>();
  /** What each note had as its listeners were last told. */
  const told = new Map<NotePath, NoteOutcome | undefined>();

  const tell = (paths: Iterable<NotePath>) => {
    for (const path of paths) {
      const ofPath = listeners.get(path);
      if (ofPath === undefined || ofPath.size === 0) continue;
      const now = of(path);
      if (told.get(path) === now) continue;
      told.set(path, now);
      for (const listener of ofPath) listener();
    }
  };

  const reads: ReadsByVersion<NoteOutcome> = createNoteReads<NoteOutcome>({
    vault,
    capabilities,
    wanted,
    listed,
    // A text that was read stays while it cannot be read again, and so does what was typed.
    keep: (path, outcome) => {
      if (outcome._tag === "Read") options.noteRead?.(path, outcome.text);
      const isKnown = outcome._tag === "Read" || outcome._tag === "NotText";
      if (isKnown) readAgain.add(path);
      return isKnown || reads.of(path)?._tag !== "Read" ? outcome : reads.of(path);
    },
    changed: (paths) => {
      for (const path of paths) if (readAgain.delete(path)) typed.delete(path);
      tell(paths);
    },
  });

  const of = (path: NotePath): NoteOutcome | undefined => {
    const text = openNotes.get(path)?.text() ?? openNotes.unwrittenText(path);
    const last = typed.get(path);
    // Closed, it was written: what was read is older until it is read again.
    if (text === undefined) return last ?? reads.of(path);
    if (last?.text === text) return last;
    const read = reads.of(path);
    const outcome =
      read?._tag === "Read" && read.text === text ? read : ({ _tag: "Read", text } as const);
    typed.set(path, outcome);
    return outcome;
  };

  return {
    start: () => {
      const stops = [
        listing.subscribe(reads.tryAgain),
        // Told after `subscribe`'s of a listing, and of a write alone.
        listing.subscribeNoteListFiles(reads.readWanted),
        onReachedAgain(vault, () => {
          reads.tryAgain();
          reads.readWanted();
        }),
        ...(options.followsTyping ? [openNotes.subscribe(() => tell(listeners.keys()))] : []),
      ];
      return () => {
        for (const stop of stops) stop();
      };
    },
    of,
    subscribe: (path, listener) => {
      const ofPath = listeners.get(path) ?? new Set();
      if (ofPath.size === 0) told.set(path, of(path));
      listeners.set(path, ofPath.add(listener));
      return () => ofPath.delete(listener);
    },
    readWanted: reads.readWanted,
    listed,
  };
};
