// What this device sent to the server and no sync state holds yet: the files
// it wrote, deleted or moved there while the answer was lost, or while the
// sync they were part of failed later on. By the sync state alone, such a
// change looks like another device's; were the user to change the file
// again, put it back or delete it before the next sync, that sync would make
// a conflict copy of it, or undo what the user did.
//
// Kept in memory only, by whoever runs the syncs of a folder: what is in it
// is not known to another tab, nor after Kushi starts again.
import { sha256Hex } from "../lib/sha256/index.ts";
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

const outcomeOf = (
  answer:
    | { readonly _tag: "Ok" }
    | { readonly _tag: "Err"; readonly error: { readonly _tag: string } },
): Outcome => {
  if (answer._tag === "Ok") return "done";
  const { _tag } = answer.error;
  return _tag === "ServerUnreachable" || _tag === "ServerFailed" ? "maybe" : "no";
};

/**
 * Notes that `hash` was sent to `raw`, or a delete of it when undefined.
 * Once the server surely did it, nothing sent before is there any more: if
 * it is again later, another device did that.
 */
const note = (
  sent: SentChanges,
  base: MirrorBase,
  raw: string,
  hash: ContentHash | undefined,
  outcome: Outcome,
): void => {
  if (outcome === "no") return;
  const before = outcome === "maybe" ? sent.get(raw) : undefined;
  const hashes = [...new Set([...(before?.sent ?? []), ...(hash === undefined ? [] : [hash])])];
  const synced = base.files[raw];
  sent.set(raw, {
    ...(hashes.length > 0 ? { sent: hashes } : {}),
    ...(hash === undefined || before?.deleted === true ? { deleted: true } : {}),
    ...(synced === undefined ? {} : { base: synced }),
  });
};

/**
 * `remote`, which notes in `sent` each file written, made or deleted through
 * it; `base` is what both sides held after the last sync. Only for content
 * the folder's own file holds: the next sync takes what is there for older
 * than the folder's. A move is noted by `noteMoved`.
 */
export const notingSent = (
  remote: ServerVault,
  sent: SentChanges,
  base: MirrorBase,
): ServerVault => ({
  ...remote,
  write: async (path, content, expected) => {
    const answer = await remote.write(path, content, expected);
    const hash = answer._tag === "Ok" ? answer.value.hash : sha256Hex(content);
    note(sent, base, path.normalize("NFC"), hash, outcomeOf(answer));
    return answer;
  },
  create: async (path, content, options) => {
    const answer = await remote.create(path, content, options);
    const hash = answer._tag === "Ok" ? answer.value.hash : sha256Hex(content);
    note(sent, base, path.normalize("NFC"), hash, outcomeOf(answer));
    return answer;
  },
  deleteFile: async (path, version) => {
    const answer = await remote.deleteFile(path, version);
    note(sent, base, path.normalize("NFC"), undefined, outcomeOf(answer));
    return answer;
  },
});

/** A file a move sent to the server took along, by its paths (NFC), and its content's hash. */
export type SentMove = { readonly from: string; readonly to: string; readonly hash: ContentHash };

/** Notes in `sent` the files of a move the server gave `answer` to. */
export const noteMoved = (
  sent: SentChanges,
  base: MirrorBase,
  files: readonly SentMove[],
  answer: Parameters<typeof outcomeOf>[0],
): void => {
  const outcome = outcomeOf(answer);
  for (const { from, to, hash } of files) {
    note(sent, base, from, undefined, outcome);
    note(sent, base, to, hash, outcome);
  }
};
