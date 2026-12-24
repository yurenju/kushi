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
//
// It also tells what syncs put in the folder of other devices' changes, that
// no sync state holds yet for the same reasons: the content received, or the
// file deleted, is what the folder's file comes from, and no change made
// here. That too is written before the folder is changed.
import type { AlreadyExists, FileNotFound } from "../core/vault/index.ts";
import { isRecord } from "../lib/record/index.ts";
import { type AsyncResult, match, ok, type Result, tryCatch } from "../lib/result/index.ts";
import { sha256Hex } from "../lib/sha256/index.ts";
import { LOCAL_STATE_FOLDER } from "./excluded-paths.ts";
import type { LocalFolderFailed } from "./local-folder.ts";
import type { MirrorBase } from "./mirror.ts";
import type {
  ContentHash,
  RequestError,
  ServerVault,
  TooLarge,
  VersionConflict,
} from "./protocol.ts";

/** What a sync puts in the folder at a path: content, by its hash, or null for no file. */
export type Received = ContentHash | null;

/**
 * What was sent of one file, and received; a move is a delete at one path,
 * and content sent to, or received at, the other.
 */
export type SentFile = {
  /** The hash of each content the server may have taken from this device, oldest first. */
  readonly sent?: readonly ContentHash[];
  /** Whether the server may have deleted the file for this device. */
  readonly deleted?: true;
  /**
   * What a sync last put in the folder, or surely sent of the file since:
   * both sides held it, and the file there comes from it.
   */
  readonly received?: Received;
  /** What syncs were about to put there, when it is not known whether they did. */
  readonly receiving?: readonly Received[];
  /**
   * The cursor of the sync state `received` and `receiving` add to: a later
   * one tells what the file comes from itself, though its base may be the
   * same, the file being changed back there.
   */
  readonly cursor?: string;
  /** The file's hash in the base when it was sent or received; left out when the base had no such file. */
  readonly base?: ContentHash;
};

/** Files sent to the server, or received, and not yet in the folder's sync state, by path (NFC). */
export type SentChanges = Map<string, SentFile>;

/** `SentChanges` for who only reads them. */
export type ReadonlySentChanges = ReadonlyMap<string, SentFile>;

/** Whether `file` tells of a change sent. */
const tellsSent = ({ sent, deleted }: SentFile): boolean => sent !== undefined || deleted === true;

/** Whether `file` tells of a change received. */
const tellsReceived = ({ received, receiving }: SentFile): boolean =>
  received !== undefined || receiving !== undefined;

/** The sync state a sync goes on from: what both sides held then, and where the change log was. */
export type SyncedState = { readonly base: MirrorBase; readonly cursor?: string | undefined };

/** The one way a `SentFile` is made: what does not apply is left out, as in the file kept. */
const sentFile = (file: {
  readonly sent?: readonly ContentHash[] | undefined;
  readonly deleted?: boolean | undefined;
  readonly received?: Received | undefined;
  readonly receiving?: readonly Received[] | undefined;
  readonly cursor?: string | undefined;
  readonly base: ContentHash | undefined;
}): SentFile => {
  const { sent = [], deleted = false, received, receiving = [], cursor, base } = file;
  const anyReceived = received !== undefined || receiving.length > 0;
  return {
    ...(sent.length > 0 ? { sent } : {}),
    ...(deleted ? { deleted } : {}),
    ...(received === undefined ? {} : { received }),
    ...(receiving.length > 0 ? { receiving } : {}),
    ...(anyReceived && cursor !== undefined ? { cursor } : {}),
    ...(base === undefined ? {} : { base }),
  };
};

/** Has `changes` hold `file` at `raw`, or nothing there when it tells of nothing. */
const setFile = (changes: SentChanges, raw: string, file: SentFile): void => {
  if (tellsSent(file) || tellsReceived(file)) changes.set(raw, file);
  else changes.delete(raw);
};

export const noSentChanges = (): SentChanges => new Map();

/** Whether this device sent a change of the file at `raw` (NFC) that no sync state holds. */
export const isSent = (sent: ReadonlySentChanges, raw: string): boolean => {
  const file = sent.get(raw);
  return file !== undefined && tellsSent(file);
};

/** Whether a sync put another device's change of the file at `raw` (NFC) here, or may have, that no sync state holds. */
export const isReceived = (sent: ReadonlySentChanges, raw: string): boolean => {
  const file = sent.get(raw);
  return file !== undefined && tellsReceived(file);
};

/** Whether this device may have made the file at `raw` (NFC) on the server what it is there: `hash`. */
export const sentContent = (sent: SentChanges, raw: string, hash: ContentHash): boolean =>
  sent.get(raw)?.sent?.includes(hash) === true;

/** Whether this device may have deleted the file at `raw` (NFC) on the server. */
export const sentDelete = (sent: SentChanges, raw: string): boolean =>
  sent.get(raw)?.deleted === true;

/** Has `sent` tell no more what came down of the files at `paths` (NFC): the sync state kept in the folder does. */
export const forgetReceived = (sent: SentChanges, paths: Iterable<string>): void => {
  for (const raw of paths) {
    const file = sent.get(raw);
    if (file === undefined) continue;
    setFile(sent, raw, sentFile({ sent: file.sent, deleted: file.deleted, base: file.base }));
  }
};

/** Drops the files at `paths` (NFC): the sync state kept in the folder holds them as they are. */
export const forgetSent = (sent: SentChanges, paths: Iterable<string>): void => {
  for (const raw of paths) sent.delete(raw);
};

/**
 * What the folder's files come from, by path (NFC), `hereAt` giving each
 * file's hash there now: `base`, but for the files syncs put there since. One
 * is left out when that is not known, and so counts as changed here. Has
 * `sent` tell what is known now of those a sync was about to put there.
 */
export const comesFrom = (
  sent: SentChanges,
  base: MirrorBase,
  hereAt: (raw: string) => ContentHash | undefined,
): Map<string, ContentHash> => {
  const files = new Map(Object.entries(base.files));
  for (const [raw, file] of [...sent]) {
    if (!tellsReceived(file)) continue;
    const here = hereAt(raw) ?? null;
    const before = file.received === undefined ? (base.files[raw] ?? null) : file.received;
    const { receiving = [], ...rest } = file;
    const arrived = receiving.includes(here);
    const known = arrived || here === before || receiving.length === 0;
    const from = arrived ? here : before;
    if (known) setFile(sent, raw, arrived ? { ...rest, received: here } : rest);
    if (known && from !== null) files.set(raw, from);
    else files.delete(raw);
  }
  return files;
};

/** Whether the server carried out a request: surely ("done"), maybe, or not. */
type Outcome = "done" | "maybe" | "no";

/** What a change sent to the server (a write, create, delete or move) can fail with. */
type SendError = VersionConflict | AlreadyExists | FileNotFound | TooLarge | RequestError;

const outcomeOf = (answer: Result<unknown, SendError>): Outcome => {
  if (answer._tag === "Ok") return "done";
  const no = (): Outcome => "no";
  const maybe = (): Outcome => "maybe";
  return match<SendError, Outcome>(answer.error, {
    VersionConflict: no,
    AlreadyExists: no,
    FileNotFound: no,
    TooLarge: no,
    Unauthenticated: no,
    Forbidden: no,
    IncompatibleApiVersion: no,
    ServerUnreachable: maybe,
    ServerFailed: maybe,
  });
};

/** A file to send, by its path (NFC): its content's hash, or a delete of it when undefined. */
export type ToSend = { readonly raw: string; readonly hash: ContentHash | undefined };

/** A file to put in the folder, by its path (NFC). */
export type ToReceive = { readonly raw: string; readonly received: Received };

/** What was sent of a file, `before` being what was already, once `hash` or a delete of it is too. */
const withSent = (
  before: SentFile | undefined,
  base: MirrorBase,
  { raw, hash }: ToSend,
): SentFile =>
  sentFile({
    ...before,
    sent: [...new Set([...(before?.sent ?? []), ...(hash === undefined ? [] : [hash])])],
    deleted: hash === undefined || before?.deleted === true,
    base: base.files[raw],
  });

/** The same, once `received` is about to be put in the folder. */
const withReceiving = (
  before: SentFile | undefined,
  { base, cursor }: SyncedState,
  { raw, received }: ToReceive,
): SentFile =>
  sentFile({
    ...before,
    receiving: [...new Set([...(before?.receiving ?? []), received])],
    cursor,
    base: base.files[raw],
  });

/** Drops what was sent of the files at `paths` (NFC); what was received stays. */
const dropSent = (changes: SentChanges, paths: Iterable<string>): void => {
  for (const raw of paths) {
    const file = changes.get(raw);
    if (file === undefined) continue;
    const { received, receiving, cursor, base } = file;
    setFile(changes, raw, sentFile({ received, receiving, cursor, base }));
  }
};

/**
 * Writes what was sent, given whole, where the next sync finds it, whoever
 * runs it. Where it fails, the sync goes on all the same.
 */
export type KeepSent = (sent: ReadonlySentChanges) => AsyncResult<void, LocalFolderFailed>;

/** SHA-256 in hex, as `sha256Hex`; a browser's own does not hold up the screen over a large file. */
export type HashContent = (content: Uint8Array<ArrayBuffer>) => ContentHash | Promise<ContentHash>;

/** What a sync goes by, and keeps, of what this device sent and received: all of it, or none by default. */
export type SentOptions = {
  /**
   * What earlier syncs sent, or put in the folder, and the sync state does
   * not hold (none by default), so it is not taken for another device's
   * change, or for one made here. The sync adds what it sends and receives;
   * once its state is kept, the caller drops what that holds.
   */
  readonly sent?: SentChanges;
  /**
   * Writes `sent` where Kushi started again finds it, called before the first
   * change is made on either side with all the sync is to do; nowhere by default.
   */
  readonly keepSent?: KeepSent;
  /** Hashes what is sent, for `sent`; `sha256Hex` by default. */
  readonly hashOf?: HashContent;
};

/** What was sent and received as one sync works on it, in memory and where it is kept. */
export type SentRecord = {
  /** Notes what the sync is about to send, or to put in the folder, to be kept before the first of it is. */
  readonly intend: (file: ToSend | ToReceive) => void;
  /** Runs `send`, which sends `files`: they are kept before, and noted by its answer after. */
  readonly sending: <T, E extends SendError>(
    files: readonly ToSend[],
    send: () => AsyncResult<T, E>,
  ) => AsyncResult<T, E>;
  /**
   * Runs `receive`, which puts `files`, as the server has them, in the
   * folder: they are kept before. What was sent before is then not what is
   * there comes from. It is out of the record kept before that, as Kushi may
   * close right after; and back in it when nothing was replaced.
   */
  readonly receiving: <T, E extends { readonly _tag: string }>(
    files: readonly ToReceive[],
    receive: () => AsyncResult<T, E>,
  ) => AsyncResult<T, E>;
  /** Drops what was sent of the files at `paths`, which the server has otherwise now. */
  readonly forget: (paths: readonly string[]) => Promise<void>;
};

/**
 * The record of a sync that goes on from `state`. `sent` is what was sent and
 * received before, and is brought up to date in place; `keep` writes it where
 * the next sync finds it. What the sync leaves in `sent` is the caller's to
 * keep once it is over.
 */
export const recordOfSent = (
  sent: SentChanges,
  state: SyncedState,
  keep: KeepSent = async () => ok(undefined),
): SentRecord => {
  const { base, cursor } = state;
  /** What is kept, as far as known here, or could not be: that is not tried for each file. */
  let kept: ReadonlySentChanges = new Map(sent);
  const toSend = new Map<string, ToSend>();
  const toReceive = new Map<string, ToReceive>();
  const write = async (next: ReadonlySentChanges) => {
    kept = next;
    // Whether it could be kept is ignored: it is only a help, and `sent` has it for this tab.
    await keep(next);
  };
  /** Has `next` tell of all the sync is still about to do too, and of `files`. */
  const withIntended = (
    next: SentChanges,
    files: { readonly send?: readonly ToSend[]; readonly receive?: readonly ToReceive[] },
  ): SentChanges => {
    for (const file of [...toSend.values(), ...(files.send ?? [])]) {
      next.set(file.raw, withSent(next.get(file.raw), base, file));
    }
    for (const file of [...toReceive.values(), ...(files.receive ?? [])]) {
      next.set(file.raw, withReceiving(next.get(file.raw), state, file));
    }
    return next;
  };
  /** Notes that both sides held `received` at `raw`: that is what the folder's file comes from. */
  const holds = (raw: string, received: Received) =>
    sent.set(raw, sentFile({ received, cursor, base: base.files[raw] }));
  const isKept = ({ raw, hash }: ToSend): boolean => {
    const file = kept.get(raw);
    return hash === undefined ? file?.deleted === true : file?.sent?.includes(hash) === true;
  };
  return {
    intend: (file) => {
      if ("received" in file) toReceive.set(file.raw, file);
      else toSend.set(file.raw, file);
    },
    sending: async (files, send) => {
      if (!files.every(isKept)) await write(withIntended(new Map(sent), { send: files }));
      const answer = await send();
      const outcome = outcomeOf(answer);
      if (outcome === "no") return answer;
      for (const file of files) {
        // Once the server surely did it, nothing sent before is there any
        // more: if it is again later, another device did that. Nor does the
        // file come from what came down before any more, but from this.
        if (outcome === "maybe") sent.set(file.raw, withSent(sent.get(file.raw), base, file));
        else if (isReceived(sent, file.raw)) holds(file.raw, file.hash ?? null);
        else sent.set(file.raw, withSent(undefined, base, file));
      }
      return answer;
    },
    receiving: async (files, receive) => {
      const before = kept;
      const paths = files.map(({ raw }) => raw);
      const told = paths.some((raw) => isSent(before, raw));
      for (const raw of paths) toSend.delete(raw);
      const isExpected = ({ raw, received }: ToReceive) =>
        kept.get(raw)?.receiving?.includes(received) === true;
      if (told || !files.every(isExpected)) {
        const next = withIntended(new Map(sent), { receive: files });
        dropSent(next, paths);
        await write(next);
      }
      const done = await receive();
      if (done._tag === "Ok") {
        for (const { raw, received } of files) {
          toReceive.delete(raw);
          holds(raw, received);
        }
        return done;
      }
      // The folder failing, it may be there all the same.
      if (done.error._tag === "LocalFolderFailed") {
        for (const file of files)
          sent.set(file.raw, withReceiving(sent.get(file.raw), state, file));
      }
      if (told) await write(before);
      return done;
    },
    forget: async (paths) => {
      dropSent(sent, paths);
      for (const raw of paths) toSend.delete(raw);
      if (!paths.some((raw) => isSent(kept, raw))) return;
      const next = new Map(kept);
      dropSent(next, paths);
      await write(next);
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
export const sentChangesText = (sent: ReadonlySentChanges): string => {
  const files = Object.fromEntries([...sent].toSorted(([a], [b]) => (a < b ? -1 : 1)));
  return `${JSON.stringify({ files })}\n`;
};

const isReceivedValue = (value: unknown): value is Received =>
  value === null || typeof value === "string";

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
      const { sent = [], deleted, received, receiving = [], cursor, base } = entry;
      if (!Array.isArray(sent) || !sent.every((hash) => typeof hash === "string")) return [];
      if (received !== undefined && !isReceivedValue(received)) return [];
      if (!Array.isArray(receiving) || !receiving.every(isReceivedValue)) return [];
      if (cursor !== undefined && typeof cursor !== "string") return [];
      if (base !== undefined && typeof base !== "string") return [];
      const file = sentFile({ sent, deleted: deleted === true, received, receiving, cursor, base });
      return tellsSent(file) || tellsReceived(file) ? [[raw, file]] : [];
    }),
  );
};

/**
 * Drops from `sent` each file whose base is not that of the sync state: one
 * kept since holds it, as when Kushi closed before the record was cleared,
 * or a version that does not know the record synced. What came down is
 * dropped too when the state is a later one, whatever its base.
 */
export const dropExpired = (sent: SentChanges, { base, cursor }: SyncedState): void => {
  for (const [raw, file] of [...sent]) {
    if (file.base !== base.files[raw]) sent.delete(raw);
    else if (file.cursor !== cursor) forgetReceived(sent, [raw]);
  }
};

/** Adds what `other` has to `sent`, both going on from the same sync state. */
export const addSent = (sent: SentChanges, other: SentChanges): void => {
  for (const [raw, file] of other) {
    const known = sent.get(raw);
    // Which of two was put in the folder last is not known: what is there now tells.
    const received = [file.received, known?.received].filter((each) => each !== undefined);
    const agreed = new Set(received).size === 1;
    const receiving = [
      ...(agreed ? [] : received),
      ...(file.receiving ?? []),
      ...(known?.receiving ?? []),
    ];
    const merged = sentFile({
      sent: [...new Set([...(file.sent ?? []), ...(known?.sent ?? [])])],
      deleted: file.deleted === true || known?.deleted === true,
      received: agreed ? received[0] : undefined,
      receiving: [...new Set(receiving)],
      cursor: file.cursor ?? known?.cursor,
      base: file.base,
    });
    sent.set(raw, merged);
  }
};

/**
 * Has `sent` keep of the files at `left` (NFC) alone, which a sync left as
 * they were, what was sent. The sync's state, now kept with `base`, tells
 * what they come from.
 */
export const onlyOf = (sent: SentChanges, left: ReadonlySet<string>, base: MirrorBase): void => {
  for (const [raw, { sent: hashes, deleted }] of [...sent]) {
    if (left.has(raw)) {
      setFile(sent, raw, sentFile({ sent: hashes, deleted, base: base.files[raw] }));
    } else sent.delete(raw);
  }
};
