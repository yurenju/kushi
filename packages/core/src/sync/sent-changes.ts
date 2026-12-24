// What this device sent to the server and no sync state holds yet: the files
// it wrote, deleted or moved there while the answer was lost, or while the
// sync they were part of failed later on. By the sync state alone, such a
// change looks like another device's; were the user to change the file
// again, put it back or delete it before the next sync, that sync would make
// a conflict copy of it, or undo what the user did.
//
// Whoever runs the syncs of a folder keeps it, and the folder has it too, in
// `.kushi/local/sent.json`, so another tab, or Kushi started again, knows it.
// A sync has it written there once, before its first change goes out, with
// all it is about to send (`SentRecord`): Kushi may close at any moment after.
// Noting what then is not sent does no harm, as content counts only when the
// server has just that, and a delete at most has a file stay.
import { isRecord } from "../lib/record/index.ts";
import { type Result, tryCatch } from "../lib/result/index.ts";
import { sha256Hex } from "../lib/sha256/index.ts";
import { LOCAL_STATE_FOLDER } from "./excluded-paths.ts";
import type { MirrorBase } from "./mirror.ts";
import type { ContentHash, ServerVault } from "./protocol.ts";

/** What was sent of one file; a move is a delete at one path, and content sent to the other. */
export type SentFile = {
  /** The hash of each content the server may have taken from this device, oldest first. */
  readonly sent?: readonly ContentHash[];
  /** Whether the server may have deleted the file for this device. */
  readonly deleted?: true;
  /** The file's hash in the base when it was sent; left out when the base had no such file. */
  readonly base?: ContentHash;
};

/** Files sent to the server and not yet in the folder's sync state, by path (NFC). */
export type SentChanges = Map<string, SentFile>;

export const noSentChanges = (): SentChanges => new Map();

/** Whether this device sent a change of the file at `raw` (NFC) that no sync state holds. */
export const isSent = (sent: SentChanges, raw: string): boolean => sent.has(raw);

/** Whether this device may have made the file at `raw` (NFC) on the server what it is there: `hash`. */
export const sentContent = (sent: SentChanges, raw: string, hash: ContentHash): boolean =>
  sent.get(raw)?.sent?.includes(hash) === true;

/** Whether this device may have deleted the file at `raw` (NFC) on the server. */
export const sentDelete = (sent: SentChanges, raw: string): boolean =>
  sent.get(raw)?.deleted === true;

/** Drops the files at `paths` (NFC): the sync state kept in the folder holds them as they are. */
export const forgetSent = (sent: SentChanges, paths: Iterable<string>): void => {
  for (const raw of paths) sent.delete(raw);
};

/** Whether the server carried out a request: surely ("done"), maybe, or not. */
type Outcome = "done" | "maybe" | "no";

type Answer =
  | { readonly _tag: "Ok" }
  | { readonly _tag: "Err"; readonly error: { readonly _tag: string } };

const outcomeOf = (answer: Answer): Outcome => {
  if (answer._tag === "Ok") return "done";
  const { _tag } = answer.error;
  return _tag === "ServerUnreachable" || _tag === "ServerFailed" ? "maybe" : "no";
};

/** A file to send, by its path (NFC): its content's hash, or a delete of it when undefined. */
export type ToSend = { readonly raw: string; readonly hash: ContentHash | undefined };

/** What was sent of a file, `before` being what was already, once `hash` or a delete of it is too. */
const withSent = (
  before: SentFile | undefined,
  base: MirrorBase,
  { raw, hash }: ToSend,
): SentFile => {
  const hashes = [...new Set([...(before?.sent ?? []), ...(hash === undefined ? [] : [hash])])];
  const synced = base.files[raw];
  return {
    ...(hashes.length > 0 ? { sent: hashes } : {}),
    ...(hash === undefined || before?.deleted === true ? { deleted: true } : {}),
    ...(synced === undefined ? {} : { base: synced }),
  };
};

/**
 * Writes what was sent, given whole, where the next sync finds it, whoever
 * runs it. One that cannot tells nobody: the sync goes on all the same.
 */
export type KeepSent = (sent: ReadonlyMap<string, SentFile>) => Promise<void>;

/** SHA-256 in hex, as `sha256Hex`; a browser's own does not hold up the screen over a large file. */
export type HashContent = (content: Uint8Array<ArrayBuffer>) => ContentHash | Promise<ContentHash>;

/** What was sent as one sync works on it, in memory and where it is kept. */
export type SentRecord = {
  /** Notes what the sync is about to send, to be kept before the first of it goes out. */
  readonly intend: (file: ToSend) => void;
  /** Runs `send`, which sends `files`: they are kept before, and noted by its answer after. */
  readonly sending: <A extends Answer>(
    files: readonly ToSend[],
    send: () => Promise<A>,
  ) => Promise<A>;
  /**
   * Runs `replace`, which puts what the server has at `paths` in the folder.
   * What was sent before is then not what is there comes from. It is out of
   * the record kept before that, as Kushi may close right after; and back
   * in it when nothing was replaced.
   */
  readonly replacing: <T, E>(
    paths: readonly string[],
    replace: () => Promise<Result<T, E>>,
  ) => Promise<Result<T, E>>;
  /** Drops the files at `paths`, which the server has otherwise than sent before. */
  readonly forget: (paths: readonly string[]) => Promise<void>;
};

/**
 * The record of a sync from `base`, what both sides held after the last one.
 * `sent` is what was sent before, as `keep` last wrote it, and is brought up
 * to date in place; without `keep`, only there. What the sync leaves in
 * `sent` is the caller's to keep once it is over.
 */
export const recordOfSent = (
  sent: SentChanges,
  base: MirrorBase,
  keep: KeepSent = async () => undefined,
): SentRecord => {
  /** What is kept, or could not be: that is not tried for each file. */
  let kept: ReadonlyMap<string, SentFile> = new Map(sent);
  const intended = new Map<string, ToSend>();
  const write = async (next: typeof kept) => {
    kept = next;
    await keep(next);
  };
  const isKept = ({ raw, hash }: ToSend): boolean => {
    const file = kept.get(raw);
    return hash === undefined ? file?.deleted === true : file?.sent?.includes(hash) === true;
  };
  const drop = async (paths: readonly string[]) => {
    for (const raw of paths) intended.delete(raw);
    if (!paths.some((raw) => kept.has(raw))) return;
    const next = new Map(kept);
    forgetSent(next, paths);
    await write(next);
  };
  return {
    intend: (file) => {
      intended.set(file.raw, file);
    },
    sending: async (files, send) => {
      if (!files.every(isKept)) {
        const next = new Map(sent);
        for (const file of [...intended.values(), ...files]) {
          next.set(file.raw, withSent(next.get(file.raw), base, file));
        }
        await write(next);
      }
      const answer = await send();
      const outcome = outcomeOf(answer);
      if (outcome === "no") return answer;
      for (const file of files) {
        // Once the server surely did it, nothing sent before is there any
        // more: if it is again later, another device did that.
        const before = outcome === "maybe" ? sent.get(file.raw) : undefined;
        sent.set(file.raw, withSent(before, base, file));
      }
      return answer;
    },
    replacing: async (paths, replace) => {
      const before = kept;
      const held = paths.some((raw) => before.has(raw));
      await drop(paths);
      const replaced = await replace();
      if (replaced._tag === "Ok") forgetSent(sent, paths);
      else if (held) await write(before);
      return replaced;
    },
    forget: async (paths) => {
      forgetSent(sent, paths);
      await drop(paths);
    },
  };
};

/**
 * `remote`, which records in `record` each file written, made or deleted
 * through it. Only for content the folder's own file holds: the next sync
 * takes what is there for older than the folder's. A move is the caller's
 * to record.
 */
export const recordingSent = (
  remote: ServerVault,
  record: SentRecord,
  hashOf: HashContent = sha256Hex,
): ServerVault => ({
  ...remote,
  write: async (path, content, expected) =>
    record.sending([{ raw: path.normalize("NFC"), hash: await hashOf(content) }], () =>
      remote.write(path, content, expected),
    ),
  create: async (path, content, options) =>
    record.sending([{ raw: path.normalize("NFC"), hash: await hashOf(content) }], () =>
      remote.create(path, content, options),
    ),
  deleteFile: (path, version) =>
    record.sending([{ raw: path.normalize("NFC"), hash: undefined }], () =>
      remote.deleteFile(path, version),
    ),
});

// What is kept in the folder --------------------------------------------------

/** The record's file, from the folder's root. */
export const LOCAL_SENT_PATH = `${LOCAL_STATE_FOLDER}/sent.json`;

/** What was sent as the file holds it: JSON, paths in order, ending in a newline. */
export const sentChangesText = (sent: ReadonlyMap<string, SentFile>): string => {
  const files = Object.fromEntries([...sent].toSorted(([a], [b]) => (a < b ? -1 : 1)));
  return `${JSON.stringify({ files })}\n`;
};

/** What was sent, in `text`; undefined when it is no such record (torn, or from elsewhere). */
export const parseSentChanges = (text: string): SentChanges | undefined => {
  const parsed = tryCatch(
    (): unknown => JSON.parse(text),
    () => undefined,
  );
  const value = parsed._tag === "Ok" ? parsed.value : undefined;
  const files = isRecord(value) ? value["files"] : undefined;
  if (!isRecord(files)) return undefined;
  return new Map(
    Object.entries(files).flatMap(([raw, entry]): [string, SentFile][] => {
      if (!isRecord(entry)) return [];
      const { sent = [], deleted, base } = entry;
      if (!Array.isArray(sent) || !sent.every((hash) => typeof hash === "string")) return [];
      if (base !== undefined && typeof base !== "string") return [];
      if (sent.length === 0 && deleted !== true) return [];
      const file: SentFile = {
        ...(sent.length > 0 ? { sent } : {}),
        ...(deleted === true ? { deleted } : {}),
        ...(base === undefined ? {} : { base }),
      };
      return [[raw, file]];
    }),
  );
};

/**
 * Drops from `sent` each file whose base is not that of `base`: a sync state
 * kept since holds it, as when Kushi closed before the record was cleared,
 * or a version that does not know the record synced.
 */
export const dropExpired = (sent: SentChanges, base: MirrorBase): void => {
  for (const [raw, file] of sent) if (file.base !== base.files[raw]) sent.delete(raw);
};

/** Adds what `other` has to `sent`, both of files with the same base. */
export const addSent = (sent: SentChanges, other: SentChanges): void => {
  for (const [raw, file] of other) {
    const hashes = [...new Set([...(file.sent ?? []), ...(sent.get(raw)?.sent ?? [])])];
    sent.set(raw, {
      ...(hashes.length > 0 ? { sent: hashes } : {}),
      ...(file.deleted === true || sent.get(raw)?.deleted === true ? { deleted: true } : {}),
      ...(file.base === undefined ? {} : { base: file.base }),
    });
  }
};
