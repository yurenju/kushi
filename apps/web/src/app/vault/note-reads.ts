/** Reading the texts of the notes on screen, and only theirs: the note list's previews, a canvas's cards. */
import type { NotePath, Vault } from "@kushi/core/core/vault/index.ts";
import type { Capabilities, ExtendedCapabilities } from "@kushi/core/sync/capabilities.ts";
import { remoteOf } from "../../adapters/remote-vault.ts";
import {
  createReadsByVersion,
  type ListedVersions,
  type ReadAt,
  type ReadsByVersion,
} from "./reads-by-version.ts";
import type { VaultListing } from "./vault-listing.ts";

/** What came of reading a note. */
export type NoteOutcome =
  | { readonly _tag: "Read"; readonly text: string }
  /** The server cannot be reached and this device never downloaded the note. */
  | { readonly _tag: "NotDownloaded" }
  /** It is not text, or gone. */
  | { readonly _tag: "NotText" }
  /** It could not be read now. */
  | { readonly _tag: "Failed" };

/** How many notes one batch read asks for: more than there are near the view, so one is enough. */
const BATCH = 50;

/** How many notes are read at once where there is no batch read (a folder on this computer). */
const READS_AT_ONCE = 8;

/** The version of each of the vault's files, as last listed or written. */
export const createListedVersions = (listing: VaultListing): (() => ListedVersions) => {
  let versions: { readonly of: unknown; readonly byPath: ListedVersions } = {
    of: undefined,
    byPath: new Map(),
  };
  return () => {
    const files = listing.noteListFiles();
    if (versions.of !== files) {
      versions = {
        of: files,
        byPath: new Map(files?.map(({ path, version }) => [path, version?.token])),
      };
    }
    return versions.byPath;
  };
};

/**
 * Calls `reached` each time the server of `vault` can be reached again.
 * Returns a function that stops it.
 */
export const onReachedAgain = (vault: Vault, reached: () => void): (() => void) => {
  const remote = remoteOf(vault);
  let online = remote?.online();
  const unsubscribe = remote?.subscribe(() => {
    const now = remote.online();
    if (now === online) return;
    online = now;
    if (now) reached();
  });
  return () => unsubscribe?.();
};

/** Reads the notes `wanted`, each once for each version of it, keeping what `keep` makes of it. */
export const createNoteReads = <T>(options: {
  readonly vault: Vault;
  readonly capabilities: Capabilities;
  readonly wanted: () => Iterable<NotePath>;
  readonly listed: () => ListedVersions;
  /** What to keep of a note; for one that failed, undefined leaves what was kept before. */
  readonly keep: (path: NotePath, outcome: NoteOutcome) => T | undefined;
  readonly changed: (paths: readonly NotePath[]) => void;
}): ReadsByVersion<T> => {
  const { vault, wanted, listed, keep, changed } = options;
  const { readMany } = options.capabilities;

  const failed = (path: NotePath): ReadAt<T> => {
    const value = keep(path, { _tag: "Failed" });
    return value === undefined ? undefined : { value, version: undefined };
  };
  const notDownloaded = (path: NotePath): ReadAt<T> => ({
    value: keep(path, { _tag: "NotDownloaded" }),
    version: undefined,
  });

  const readBatch = async (
    paths: readonly NotePath[],
    versions: ListedVersions,
    read: ExtendedCapabilities["readMany"],
  ): Promise<ReadonlyMap<NotePath, ReadAt<T>>> => {
    const batch = await read(paths);
    if (batch._tag === "Err") return new Map(paths.map((path) => [path, failed(path)]));
    const found = new Map<NotePath, ReadAt<T>>([
      ...batch.value.notes.map(
        ({ path, text, version }) =>
          [path, { value: keep(path, { _tag: "Read", text }), version: version.token }] as const,
      ),
      ...batch.value.notDownloaded.map((path) => [path, notDownloaded(path)] as const),
    ]);
    // Neither read nor to be downloaded: there is no text to show at the version listed.
    return new Map(
      paths.map((path) => [
        path,
        found.get(path) ?? {
          value: keep(path, { _tag: "NotText" }),
          version: versions.get(path),
        },
      ]),
    );
  };

  const readOne = async (path: NotePath, version: string | undefined): Promise<ReadAt<T>> => {
    const note = await vault.readNote(path);
    if (note._tag === "Ok") {
      const { text } = note.value;
      return { value: keep(path, { _tag: "Read", text }), version: note.value.version.token };
    }
    // Not text at the version listed, whenever it is read.
    if (note.error._tag === "NotUtf8") {
      return { value: keep(path, { _tag: "NotText" }), version };
    }
    // A local copy still downloading reads what is not in its folder yet from the server.
    return note.error._tag === "VaultAccessFailed" && remoteOf(vault)?.online() === false
      ? notDownloaded(path)
      : failed(path);
  };

  return createReadsByVersion<T>({
    wanted,
    listed,
    changed,
    ...(readMany === undefined
      ? {
          size: 1,
          atOnce: READS_AT_ONCE,
          read: async (paths, versions) =>
            new Map(
              await Promise.all(
                paths.map(async (path) => [path, await readOne(path, versions.get(path))] as const),
              ),
            ),
        }
      : {
          size: BATCH,
          atOnce: 1,
          read: (paths, versions) => readBatch(paths, versions, readMany),
        }),
  });
};
