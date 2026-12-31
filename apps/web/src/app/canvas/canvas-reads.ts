/**
 * What the cards (卡片) of an open canvas (白板) read of the vault: the texts
 * of the notes the view rests on, and images. What the view only passes over
 * is not read, and nothing here is ever written.
 */
import { createContext, useCallback, useContext, useState, useSyncExternalStore } from "react";
import {
  type CanvasNode,
  isCard,
  nodesIn,
  shownArea,
  vaultFileAt,
} from "@kushi/core/core/canvas/index.ts";
import type { VaultFiles } from "@kushi/core/core/links/index.ts";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import { isNote, type NotePath, type Vault } from "@kushi/core/core/vault/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import type { Capabilities } from "@kushi/core/sync/capabilities.ts";
import type { LinkFiles } from "../../editor/view/index.ts";
import type { ComingBack } from "../vault/coming-back.ts";
import { createListedVersions, createNoteReads, type NoteOutcome } from "../vault/note-reads.ts";
import type { OpenNotes } from "../vault/open-notes.ts";
import type { ReadsByVersion } from "../vault/reads-by-version.ts";
import type { VaultListing } from "../vault/vault-listing.ts";
import { onReachedAgain } from "@kushi/core/sync/remote-sync.ts";
import { onReadAgain } from "@kushi/core/workflows/read-again.ts";
import type { CanvasStore } from "@kushi/core/workflows/canvas/canvas-store.ts";
import { createDrawQueue, type DrawQueue } from "./draw-queue.ts";
import { createImageReads, type ImageReads } from "./image-reads.ts";
import { onRest } from "./resting.ts";

type CanvasReads = {
  /** Reads what the view rests on, from now on. Returns a function that stops it. */
  readonly start: () => () => void;
  /** What came of reading the note at `path`, with changes not written yet; undefined until it was read. */
  readonly note: (path: NotePath) => NoteOutcome | undefined;
  readonly subscribeNote: (path: NotePath, listener: () => void) => () => void;
  /** Whether the view last rested where the card or the group `id` is in sight. */
  readonly restsOn: (id: string) => boolean;
  readonly subscribeRest: (listener: () => void) => () => void;
  readonly images: ImageReads;
  /** The version of the file at `path` as last listed; undefined when it has none. */
  readonly versionOf: (path: NotePath) => string | undefined;
  readonly subscribeVersions: (listener: () => void) => () => void;
  /** Calls `retry` when what could not be read may be there now. */
  readonly onRetry: (retry: () => void) => () => void;
  /** The files of the vault, to find what a note embeds. */
  readonly files: LinkFiles;
  /** Draws the texts of the cards. */
  readonly drawing: DrawQueue;
};

export const createCanvasReads = (options: {
  readonly vault: Vault;
  readonly capabilities: Capabilities;
  readonly listing: VaultListing;
  readonly openNotes: OpenNotes;
  readonly comingBack: ComingBack;
  readonly clock: Clock;
  readonly store: CanvasStore;
}): CanvasReads => {
  const { vault, listing, openNotes, store } = options;
  const listed = createListedVersions(listing);
  const noteListeners = new Map<NotePath, Set<() => void>>();
  const restListeners = new Set<() => void>();
  const retries = new Set<() => void>();
  const drawing = createDrawQueue();
  let rested: ReadonlySet<string> = new Set();

  const nodesInSight = (): readonly CanvasNode[] => {
    const { canvas, view, size } = store.state();
    return nodesIn(canvas, shownArea(view, size));
  };

  /** The notes of the cards the view rested on, for as long as they are in sight and show their text. */
  const wanted = (): readonly NotePath[] => {
    const files: VaultFiles | undefined = listing.files();
    if (files === undefined || store.state().detail !== "content") return [];
    return nodesInSight().flatMap((node) => {
      if (!isCard(node) || node.kind !== "file" || !rested.has(node.id)) return [];
      const path = vaultFileAt(files, node.file);
      return path !== undefined && isNote(path) ? [path] : [];
    });
  };

  const notes: ReadsByVersion<NoteOutcome> = createNoteReads<NoteOutcome>({
    vault,
    capabilities: options.capabilities,
    wanted,
    listed,
    // A text that was read stays while it cannot be read again.
    keep: (path, outcome) =>
      outcome._tag === "Read" || notes.of(path)?._tag !== "Read" || outcome._tag === "NotText"
        ? outcome
        : notes.of(path),
    changed: (paths) => {
      for (const path of paths) for (const listener of noteListeners.get(path) ?? []) listener();
    },
  });

  /** What is typed and not written yet, the same object for the same text. */
  const unwritten = new Map<NotePath, NoteOutcome & { readonly _tag: "Read" }>();

  return {
    start: () => {
      const stops = [
        onRest(store, options.clock, () => {
          rested = new Set(nodesInSight().map(({ id }) => id));
          notes.readWanted();
          for (const listener of restListeners) listener();
        }),
        listing.subscribe(notes.tryAgain),
        // Told after `subscribe`'s of a listing, and of a write alone.
        listing.subscribeNoteListFiles(notes.readWanted),
        onReachedAgain(vault, () => {
          notes.tryAgain();
          notes.readWanted();
        }),
        onReadAgain(vault, options.comingBack, async () => {
          for (const retry of retries) retry();
        }),
        drawing.stop,
      ];
      return () => {
        rested = new Set();
        for (const stop of stops) stop();
      };
    },
    note: (path) => {
      const text = openNotes.get(path)?.text() ?? openNotes.unwrittenText(path);
      if (text === undefined) return notes.of(path);
      const last = unwritten.get(path);
      if (last?.text === text) return last;
      const outcome = { _tag: "Read", text } as const;
      unwritten.set(path, outcome);
      return outcome;
    },
    subscribeNote: (path, listener) => {
      const ofPath = noteListeners.get(path) ?? new Set();
      noteListeners.set(path, ofPath.add(listener));
      return () => ofPath.delete(listener);
    },
    restsOn: (id) => rested.has(id),
    subscribeRest: (listener) => {
      restListeners.add(listener);
      return () => restListeners.delete(listener);
    },
    images: createImageReads(vault),
    versionOf: (path) => listed().get(path),
    subscribeVersions: listing.subscribeNoteListFiles,
    onRetry: (retry) => {
      retries.add(retry);
      return () => retries.delete(retry);
    },
    files: { current: listing.files, onChange: listing.subscribe },
    drawing,
  };
};

export const CanvasReadsContext = createContext<CanvasReads | undefined>(undefined);

export const useCanvasReads = (): CanvasReads =>
  useContext(CanvasReadsContext) ?? panic("useCanvasReads outside a canvas");

/** What came of reading the note at `path`, kept current. */
export const useNoteOutcome = (path: NotePath): NoteOutcome | undefined => {
  const reads = useCanvasReads();
  const subscribe = useCallback(
    (listener: () => void) => reads.subscribeNote(path, listener),
    [reads, path],
  );
  return useSyncExternalStore(subscribe, () => reads.note(path));
};

/** The version of the file at `path` as last listed, kept current. */
export const useVersionOf = (path: NotePath | undefined): string | undefined => {
  const reads = useCanvasReads();
  return useSyncExternalStore(reads.subscribeVersions, () =>
    path === undefined ? undefined : reads.versionOf(path),
  );
};

/** Whether the view rests on the card or the group `id` now, which is when its note is read. */
export const useRestsOn = (id: string): boolean => {
  const reads = useCanvasReads();
  return useSyncExternalStore(reads.subscribeRest, () => reads.restsOn(id));
};

/** Whether the view has rested on the card or the group `id` since it is drawn. */
export const useRestedOn = (id: string): boolean => {
  const rests = useRestsOn(id);
  const [rested, setRested] = useState(rests);
  if (rests && !rested) setRested(true);
  return rested;
};
