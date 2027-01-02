import { DurableObject } from "cloudflare:workers";
import { decodeUtf8, encodeUtf8 } from "@kushi/core/lib/utf8/index.ts";
import { SIZE_LIMITS } from "@kushi/core/sync/limits.ts";
import {
  addTask,
  type ChangeStamp,
  type Day,
  emptyTasksFile,
  parseTasksFile,
  type TasksFile,
  taskStorePath,
  writeTasksFile,
} from "@kushi/core/core/tasks/index.ts";
import {
  emptySettingsFile,
  parseSettingsFile,
  type SettingsFile,
  settingsPath,
} from "@kushi/core/core/settings/index.ts";
import {
  type AsyncResult,
  err,
  fromPromise,
  ok,
  panic,
  type Result,
  tryCatch,
} from "@kushi/core/lib/result/index.ts";
import { sha256Hex as sha256HexNow } from "@kushi/core/lib/sha256/index.ts";
import {
  foldersAbove,
  nextFreePath,
  isInDotEntry,
  isNote,
  type NotePath,
  parseNotePath,
} from "@kushi/core/core/vault/index.ts";
import {
  appendToSection,
  type Heading,
  linkNameOf,
  type MovePlan,
  type NoteToCheck,
  noteTitleOf,
  type Publication,
  publicationOf,
  type PublishedArticle,
  type PublishedAt,
  publishedAt,
  rewriteLinks,
  unpublishingOf,
  withProperties,
} from "@kushi/core/editor/core/index.ts";
import { withTasksNow } from "@kushi/core/sync/merge-notes.ts";
import {
  byPath,
  canvasContent,
  type CanvasToCheck,
  descriptionsNotWritten,
  filesFollowing,
  type FollowingFile,
  type MoveStamp,
  namesAMoveChanges,
  notesMovedBy,
  planServerMove,
  rewriteCanvases,
  roomForCanvases,
} from "@kushi/core/sync/server-move.ts";
import {
  type AppendResult,
  type ErrorBody,
  parseChangeEvent,
  parseReport,
} from "@kushi/core/sync/http-server-vault.ts";
import {
  changesKeptSince,
  forgetsOldText,
  HISTORY_STEP_MS,
  KEPT_MS,
  keptSince,
  startsNewVersion,
} from "@kushi/core/sync/history.ts";
import {
  activityEventOf,
  activityId,
  activityPlace,
  isProblem,
  mergedActivity,
  newestFirst,
  type LoggedChange,
  type MergedChange,
} from "@kushi/core/sync/activity.ts";
import type {
  ChangeEvent,
  Changes,
  ContentHash,
  DescriptionsMoved,
  HistoryVersion,
  ListEntry,
  Listing,
  ReadNote,
  Report,
  Moved,
  MoveOptions,
  RewrittenNote,
  RestoreTrashedOptions,
  ServerVersion,
  TrashedFile,
  Untrashed,
  WithTitle,
  Written,
} from "@kushi/core/sync/protocol.ts";
import {
  characterCount,
  type SearchHit,
  searchNotes,
  TRIGRAM_LENGTH,
} from "@kushi/core/sync/search.ts";
import type { VaultContents } from "@kushi/core/sync/server-vaults.ts";
import { OPENING_SCAN, openingOf } from "@kushi/core/sync/trash-opening.ts";
import { parsePathKey, type PathKey } from "@kushi/core/sync/diagnostics/index.ts";
import { isKeptAsText } from "@kushi/core/sync/kept-text.ts";
import { indexLinks, migrate, VAULT_MIGRATIONS } from "./migrations.ts";
import type { LinkingVault, SettingsProblem } from "./linking.ts";
import {
  addedTaskOf,
  type ChangedTasks,
  parentThere,
  problemOf,
  summariesIn,
  type TaskAuthor,
  type TaskOutcome,
  type TaskProblem,
  tasksTextInR2,
  type TaskUpdate,
  updateTaskIn,
} from "./tasks.ts";
import { linkedFilesOfPaths } from "@kushi/core/core/links/index.ts";
import { MAX_IMAGES, PUBLISHED_TO } from "@kushi/core/core/publishing/index.ts";
import type {
  ArticleBody,
  PublishBody,
  PublishingProblem,
} from "@kushi/core/sync/publishing-http.ts";
import {
  type Attempt,
  type GitHubToken,
  type NewAttempt,
  publishingStore,
} from "../publishing/store.ts";
import { claimAttachment } from "../cleanup/claim.ts";
import { sha256Hex } from "../sha256.ts";

/**
 * What a vault operation gives. Plain objects, as outcomes cross the RPC
 * boundary: the error is already the body the API answers with.
 */
export type Outcome<T> =
  | { readonly _tag: "Ok"; readonly value: T }
  | { readonly _tag: "Err"; readonly error: ErrorBody };

/**
 * Where a file's content is: the text of a note, of the task store or of a canvas, kept
 * here (`isKeptAsText`), or, when `text` is null, an attachment in R2 under
 * `hash`. The Worker reads attachments from R2 itself, so they never cross the RPC boundary (ADR 0015).
 */
export type StoredContent = {
  readonly hash: ContentHash;
  readonly text: string | null;
};

/** What a move gives, and which of the two it moved. */
type MovedEntry = Moved & { readonly kind: "file" | "folder" };

/**
 * What R2 has to do before a move: give the canvases under the hashes
 * `unread` and the files that follow it under `texts`, and take `unstored`.
 */
type NeedsR2 = {
  readonly _tag: "R2";
  readonly unread: readonly ContentHash[];
  readonly texts: readonly ContentHash[];
  readonly unstored: readonly {
    readonly hash: ContentHash;
    readonly content: Uint8Array<ArrayBuffer>;
  }[];
};

/** What storing a file gives: its new version, hash and modification time. */
type StoredWrite = Written & { readonly modifiedAt: number };

/** A file as read: where its content is, and its version. */
export type StoredRead = StoredContent & { readonly version: ServerVersion };

type FileRow = {
  path: string;
  kind: "file" | "directory";
  version: string;
  hash: string | null;
  text: string | null;
  /** When the file was last modified; null for a directory. */
  modified_at: number | null;
  /** What its text says for its title (筆記標題); null for nothing, and with no text here. */
  title: string | null;
};

/** What is told of the title of the file at `path`: nothing for what is no note, or whose text is not here (`hasText`). */
const toldTitle = (path: string, hasText: boolean, title: string | null): WithTitle =>
  hasText && isNote(path) ? { title } : {};

/**
 * A version in a file's history, and who saved it: the `device` the
 * write came with (see `actorOf`), "" when nobody said.
 */
export type SavedVersion = HistoryVersion & { readonly device: string };

type HistoryRow = {
  seq: number;
  path: string;
  started_at: number;
  saved_at: number;
  device: string;
  hash: string;
  text: string | null;
  /** 1 when it was saved as a file whose old text goes (`forgetsOldText`), else 0. */
  passing: number;
};

type TrashRow = {
  seq: number;
  path: string;
  deleted_at: number;
  hash: string;
  text: string | null;
};

/**
 * An entry of the activity log as the vault keeps it: who made the change
 * is the actor `actorOf` gave, which the API names (`namedActivity`).
 */
export type LoggedActivity = MergedChange<string>;

/** The SQL condition on `changes` for a change the activity log shows: one with who and when. */
const LOGGED_ACTIVITY = "actor IS NOT NULL AND at IS NOT NULL";
/**
 * The SQL condition on `changes` for a problem, as `isProblem` tells it of
 * the event the change becomes: a conflict copy.
 */
const A_PROBLEM = "json_extract(event, '$.conflictOf') IS NOT NULL";

/**
 * The SQL condition on a row's `path` for a note's, as `isNote` tells it. Not
 * every file with text here is one: the task store and the canvases have text too, and so does
 * a file that was either before it was renamed.
 */
const A_NOTE = "substr(path, -3) = '.md'";

/** The SQL condition on a row's `path` for a canvas's (白板), as `isCanvas` tells it. */
const A_CANVAS = "substr(path, -7) = '.canvas'";

/**
 * The SQL condition on a version whose content is kept only 30 days: an
 * attachment's, or one saved as a file whose old text goes, and at the path
 * of such a file still (`forgetsOldText`); binds the task store's path.
 */
const PASSES = `(text IS NULL OR (passing = 1 AND (path = ? OR ${A_CANVAS})))`;

/**
 * The SQL condition on a row of `history` for a version left behind: of a file
 * that is gone from its path and from the trash; binds `since()`. What was
 * deleted before then has left the trash, also while `purge` has not run.
 */
const LEFT_BEHIND = `(NOT EXISTS (SELECT 1 FROM files WHERE files.path = history.path AND kind = 'file')
  AND path NOT IN (SELECT path FROM trash WHERE deleted_at >= ?))`;

/** What a `delete` in the change log took away, as it is kept beside the event. */
const deletedKindOf = (stored: unknown): "file" | "folder" =>
  typeof stored === "object" && stored !== null && "kind" in stored && stored.kind === "folder"
    ? "folder"
    : "file";

/** A path as the database holds it: only ever one a request brought in, parsed. */
const storedPath = (raw: string): NotePath => {
  const parsed = parseNotePath(raw);
  return parsed._tag === "Ok"
    ? parsed.value
    : panic("The vault holds something that is not a note path.");
};

// The messages of defects end up in Workers Logs, so none here holds a path or content.

/** How many paths one page of a batch read (`readNotes`) covers. */
export const READ_PAGE = 50;

const done = <T>(value: T): Outcome<T> => ({ _tag: "Ok", value });
const refused = (error: ErrorBody["error"], extra: Partial<ErrorBody> = {}): Outcome<never> => ({
  _tag: "Err",
  error: { error, ...extra },
});

/** How long what an append, or a task added, with an idempotency key answered is kept: 30 days. */
const APPEND_KEPT_MS = 30 * 24 * 60 * 60 * 1000;

/** What an append answered, as kept for its Idempotency-Key. */
const appendResultOf = (stored: string): AppendResult => {
  const value: unknown = JSON.parse(stored);
  return typeof value === "object" &&
    value !== null &&
    "version" in value &&
    typeof value.version === "string" &&
    "hash" in value &&
    typeof value.hash === "string" &&
    "created" in value &&
    typeof value.created === "boolean" &&
    "headingAdded" in value &&
    typeof value.headingAdded === "boolean"
    ? {
        version: value.version,
        hash: value.hash,
        created: value.created,
        headingAdded: value.headingAdded,
      }
    : panic("A kept append result is broken.");
};

/** How long a ticket for a live connection can be used. */
const TICKET_LIFETIME_MS = 60_000;
/** Where the tickets are kept in the object's key-value storage, by ticket. */
const TICKET_PREFIX = "live-ticket:";

/** A ticket as stored: until when it opens a connection, and for which grant. */
type Ticket = { readonly expires: number; readonly grant: string };

const ticketOf = (stored: unknown): Ticket | undefined =>
  typeof stored === "object" &&
  stored !== null &&
  "expires" in stored &&
  typeof stored.expires === "number" &&
  "grant" in stored &&
  typeof stored.grant === "string"
    ? { expires: stored.expires, grant: stored.grant }
    : undefined;

/** The tag a live connection is accepted with: the grant whose ticket opened it. */
const grantTag = (grant: string): string => `grant:${grant}`;

/** The WebSocket close code for a connection whose grant, or vault, ended. */
const POLICY_VIOLATION = 1008;

const closeSocket = (socket: WebSocket, reason: string): void => {
  // A socket closed already throws, and there is nothing left to do.
  tryCatch(
    () => socket.close(POLICY_VIOLATION, reason),
    () => undefined,
  );
};

/** What a live connection keeps across hibernation: how far it has been given the log. */
type LiveAttachment = { readonly cursor: string };

/** The cursor a live connection's attachment holds; undefined when it holds none. */
const cursorOf = (attachment: unknown): string | undefined =>
  typeof attachment === "object" &&
  attachment !== null &&
  "cursor" in attachment &&
  typeof attachment.cursor === "string"
    ? attachment.cursor
    : undefined;

const randomTicket = (): string =>
  [...crypto.getRandomValues(new Uint8Array(32))]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");

/**
 * One vault: its file list, the notes' text, and the change log, in the
 * object's SQLite. Notes (`.md` in UTF-8), canvases (白板) and the task store keep their text
 * here, of which only the notes' is indexed for search and links; every other
 * file is an attachment in R2 under its SHA-256, so the same content is
 * stored once. The API's Worker reads and writes attachments in R2 itself
 * (ADR 0015); this object only records their hashes. Live connections are WebSockets the object accepts with
 * hibernation; each new change is pushed to them.
 */
export class VaultObject extends DurableObject {
  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env);
    // Nothing reaches the object before its schema is current. If a
    // migration throws, the object resets and the next request tries again.
    void ctx.blockConcurrencyWhile(async () => migrate(ctx.storage, VAULT_MIGRATIONS));
  }

  private get sql(): SqlStorage {
    return this.ctx.storage.sql;
  }

  /** The vault's key for path tokens (路徑代號): always the same one. */
  pathKey(): PathKey {
    const { key } = this.sql.exec<{ key: string }>("SELECT key FROM path_key").one();
    return parsePathKey(key) ?? panic("The vault's key for path tokens is broken.");
  }

  private row(path: string): FileRow | undefined {
    return this.sql.exec<FileRow>("SELECT * FROM files WHERE path = ?", path).toArray()[0];
  }

  private cursor(): string {
    const row = this.sql.exec<{ seq: number | null }>("SELECT MAX(seq) AS seq FROM changes").one();
    return String(row.seq ?? 0);
  }

  /**
   * Logs `event`, made by `actor` (`actorOf`; "" when nobody said, and the
   * activity log leaves it out), now. `deleted` says what a `delete` took
   * away; it is kept in the event's JSON, where a client reading the change
   * log does not see it.
   */
  private log(event: ChangeEvent, actor: string, deleted?: "file" | "folder"): void {
    const stored = deleted === undefined ? event : { ...event, kind: deleted };
    this.sql.exec(
      "INSERT INTO changes (event, actor, at) VALUES (?, ?, ?)",
      JSON.stringify(stored),
      actor === "" ? null : actor,
      Date.now(),
    );
    this.pushSoon();
  }

  private pushScheduled = false;

  /**
   * Pushes the new changes once the transaction that logged them is done.
   * What is pushed is read back from the log, so a change rolled back is
   * never pushed.
   */
  private pushSoon(): void {
    if (this.pushScheduled) return;
    this.pushScheduled = true;
    queueMicrotask(() => {
      this.pushScheduled = false;
      this.push();
    });
  }

  /** Gives each live connection the changes it has not had yet. */
  private push(): void {
    const after = new Map<string, Changes | undefined>();
    for (const socket of this.ctx.getWebSockets()) {
      const cursor = cursorOf(socket.deserializeAttachment());
      if (cursor === undefined) continue;
      if (!after.has(cursor)) after.set(cursor, this.changesSince(cursor));
      const changes = after.get(cursor);
      if (changes === undefined || changes.changes.length === 0) continue;
      // A socket closing already fails to send: its client connects again and catches up.
      const sent = tryCatch(
        () => socket.send(JSON.stringify(changes)),
        () => undefined,
      );
      if (sent._tag === "Ok") {
        socket.serializeAttachment({ cursor: changes.cursor } satisfies LiveAttachment);
      }
    }
  }

  /** A ticket for one live connection of the grant `grant`, good for a minute. */
  async issueTicket(grant: string): Promise<string> {
    const now = Date.now();
    const tickets = await this.ctx.storage.list({ prefix: TICKET_PREFIX });
    const expired = [...tickets]
      .filter(([, stored]) => (ticketOf(stored)?.expires ?? 0) <= now)
      .map(([key]) => key);
    if (expired.length > 0) await this.ctx.storage.delete(expired);
    const ticket = randomTicket();
    const stored: Ticket = { expires: now + TICKET_LIFETIME_MS, grant };
    await this.ctx.storage.put(`${TICKET_PREFIX}${ticket}`, stored);
    return ticket;
  }

  /**
   * Ends what a revoked grant has here: its live connections close and its
   * tickets no longer open one.
   */
  async endGrant(grant: string): Promise<void> {
    const tickets = await this.ctx.storage.list({ prefix: TICKET_PREFIX });
    const its = [...tickets].filter(([, stored]) => ticketOf(stored)?.grant === grant);
    if (its.length > 0) await this.ctx.storage.delete(its.map(([key]) => key));
    for (const socket of this.ctx.getWebSockets(grantTag(grant))) {
      closeSocket(socket, "The grant was revoked.");
    }
  }

  /**
   * Opens a live connection: a WebSocket, let in by a ticket this vault gave
   * and not used yet. It first gets the changes after the cursor it asked
   * from, then each new one.
   */
  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const key = `${TICKET_PREFIX}${url.searchParams.get("ticket") ?? ""}`;
    const ticket = ticketOf(await this.ctx.storage.get(key));
    if (ticket === undefined) return new Response("No such ticket.", { status: 403 });
    await this.ctx.storage.delete(key);
    if (ticket.expires <= Date.now()) {
      return new Response("The ticket has expired.", { status: 403 });
    }
    // From here on nothing waits, so no change slips in between the catching up and the pushing.
    const changes = this.changesSince(url.searchParams.get("cursor") ?? "");
    if (changes === undefined) {
      return new Response("This vault never gave that cursor.", { status: 400 });
    }
    const [client, server] = Object.values(new WebSocketPair());
    if (client === undefined || server === undefined) return panic("A WebSocketPair has two ends.");
    this.ctx.acceptWebSocket(server, [grantTag(ticket.grant)]);
    server.serializeAttachment({ cursor: changes.cursor } satisfies LiveAttachment);
    if (changes.changes.length > 0) server.send(JSON.stringify(changes));
    return new Response(null, { status: 101, webSocket: client });
  }

  /** A client says nothing on a live connection; whatever it sends is ignored. */
  override webSocketMessage(): void {}

  override webSocketClose(socket: WebSocket, code: number, reason: string): void {
    // Closing in turn; a socket closed already throws, and there is nothing left to do.
    tryCatch(
      () => socket.close(code, reason),
      () => undefined,
    );
  }

  /**
   * Gets the content ready to store, before any check: text kept here, or an
   * attachment put into R2 (content addressed, so putting it twice is the
   * same object). The check and the write that follow run without a gap.
   * Only for content small enough to cross the RPC boundary: the API stores
   * attachments in R2 itself and records them with `createAttachment`.
   */
  private async prepare(path: NotePath, content: Uint8Array<ArrayBuffer>): Promise<StoredContent> {
    const hash = await sha256Hex(content);
    if (isKeptAsText(path, content, this.env.TEST_SIZE_LIMITS ?? SIZE_LIMITS)) {
      const text = decodeUtf8(content);
      if (text._tag === "Ok") return { hash, text: text.value };
    }
    if (!(await claimAttachment(this.env, hash))) {
      await this.env.ATTACHMENTS.put(hash, content, { sha256: hash });
    }
    return { hash, text: null };
  }

  /**
   * The folders above `path` that are missing, when nothing is at `path` and
   * no file stands where one of those folders should be.
   */
  private placeFor(path: NotePath): Outcome<NotePath[]> {
    if (this.row(path) !== undefined) return refused("already_exists");
    const above = foldersAbove(path);
    const rows = above.map((folder) => this.row(folder));
    if (rows.some((row) => row?.kind === "file")) return refused("not_found");
    return done(above.filter((_, index) => rows[index] === undefined));
  }

  private addFolders(missing: readonly NotePath[], actor: string): void {
    for (const path of missing) {
      this.sql.exec(
        "INSERT INTO files (path, kind, version, hash, text) VALUES (?, 'directory', '', NULL, NULL)",
        path,
      );
      this.log({ type: "create", entry: { kind: "folder", path } }, actor);
    }
  }

  /**
   * Stores the content at `path` as written by `device`, and keeps it in the
   * file's history (see `startsNewVersion`); `fresh` starts a new history
   * version whatever the rule says. `modifiedAt` is now, unless the write is
   * the server's own and keeps the time the file had.
   */
  private storeFile(
    path: NotePath,
    hash: ContentHash,
    text: string | null,
    device: string,
    fresh = false,
    modifiedAt = Date.now(),
  ): StoredWrite {
    const version = crypto.randomUUID();
    const title = text === null ? null : (noteTitleOf(text) ?? null);
    const over = this.sql
      .exec<{ hash: string | null }>("SELECT hash FROM files WHERE path = ?", path)
      .toArray()[0]?.hash;
    if (over === undefined) {
      // Of a file that was here and left the trash since `purge` last ran: with
      // a file here again, its versions would be taken for this one's.
      this.sql.exec(`DELETE FROM history WHERE path = ? AND ${LEFT_BEHIND}`, path, this.since());
    }
    this.sql.exec(
      "INSERT OR REPLACE INTO files (path, kind, version, hash, text, modified_at, title) VALUES (?, 'file', ?, ?, ?, ?, ?)",
      path,
      version,
      hash,
      text,
      modifiedAt,
      title,
    );
    indexLinks(this.sql, path, isNote(path) ? (text ?? "") : "");
    this.remember(path, over ?? undefined, hash, text, device, fresh);
    return { version, hash, modifiedAt, ...toldTitle(path, text !== null, title) };
  }

  private remember(
    path: NotePath,
    over: ContentHash | undefined,
    hash: ContentHash,
    text: string | null,
    device: string,
    fresh: boolean,
  ): void {
    const now = Date.now();
    const passing = forgetsOldText(path) ? 1 : 0;
    const newest = this.sql
      .exec<HistoryRow>("SELECT * FROM history WHERE path = ? ORDER BY seq DESC LIMIT 1", path)
      .toArray()[0];
    if (
      fresh ||
      newest === undefined ||
      startsNewVersion(
        path,
        {
          startedAt: newest.started_at,
          device: newest.device,
          hash: newest.hash,
          passing: newest.passing === 1,
        },
        over,
        device,
        now,
      )
    ) {
      this.sql.exec(
        "INSERT INTO history (path, started_at, saved_at, device, hash, text, passing) VALUES (?, ?, ?, ?, ?, ?, ?)",
        path,
        now,
        now,
        device,
        hash,
        text,
        passing,
      );
      // `purge` runs when someone looks at the past. The task store and the
      // canvases go on getting versions whether or not anyone does, so they
      // forget here too.
      if (forgetsOldText(path)) {
        this.sql.exec(
          `DELETE FROM history WHERE path = ? AND saved_at < ? AND ${PASSES}`,
          path,
          this.since(),
          taskStorePath,
        );
      }
    } else {
      this.sql.exec(
        "UPDATE history SET saved_at = ?, device = ?, hash = ?, text = ?, passing = ? WHERE seq = ?",
        now,
        device,
        hash,
        text,
        passing,
        newest.seq,
      );
    }
  }

  /**
   * From when on what the vault deleted, or wrote over, is kept: for 30 days
   * (`keptSince`). The days stand still while the vault is deleted, from
   * `deletedAt`, and for as long after it is restored everything there was
   * then is kept: nobody could look at it, and nothing of it is to be gone.
   */
  private since(deletedAt?: number): number {
    const at = deletedAt ?? Date.now();
    const restored = this.restoredAt();
    const since = keptSince(at);
    return restored !== undefined && at < restored.until ? Math.min(restored.since, since) : since;
  }

  /** Until when what was deleted at `deletedAt` is kept, where that is past its 30 days (`since`). */
  private keptUntil(deletedAt: number): number | undefined {
    const restored = this.restoredAt();
    return restored !== undefined &&
      deletedAt >= restored.since &&
      deletedAt + KEPT_MS < restored.until
      ? restored.until
      : undefined;
  }

  /** What was kept as the vault was last restored: from `since` on, until `until`. */
  private restoredAt() {
    return this.sql
      .exec<{ since: number; until: number }>("SELECT since, until FROM restored")
      .toArray()[0];
  }

  /** The vault, deleted at `deletedAt`, is about to be restored. */
  restoring(deletedAt: number): void {
    const since = this.since(deletedAt);
    this.ctx.storage.transactionSync(() => {
      this.sql.exec("DELETE FROM restored");
      this.sql.exec(
        "INSERT INTO restored (since, until) VALUES (?, ?)",
        since,
        Date.now() + KEPT_MS,
      );
    });
  }

  /** The vault was deleted: its live connections close, and no ticket opens another. */
  async endConnections(): Promise<void> {
    const tickets = await this.ctx.storage.list({ prefix: TICKET_PREFIX });
    if (tickets.size > 0) await this.ctx.storage.delete([...tickets.keys()]);
    for (const socket of this.ctx.getWebSockets()) {
      closeSocket(socket, "The vault was deleted.");
    }
  }

  /**
   * Deletes all the vault holds, for good: only for a vault the account
   * deleted 30 days ago. Its attachments stay in R2, which every vault shares,
   * until the cleanup (清理) finds no vault uses them.
   */
  async destroy(): Promise<void> {
    await this.ctx.storage.deleteAll();
  }

  /** What the vault has in it, as is told before it is deleted. */
  async contents(): Promise<VaultContents> {
    const paths = this.filePaths().filter((path) => !isInDotEntry(path));
    const notes = paths.filter(isNote).length;
    const row = this.row(taskStorePath);
    const text =
      row?.hash == null || row.text !== null
        ? ok(row?.text ?? undefined)
        : await tasksTextInR2(this.env.ATTACHMENTS, row.hash);
    const file =
      text._tag === "Err" || text.value === undefined ? undefined : parseTasksFile(text.value);
    const tasks =
      text._tag === "Ok" && file === undefined
        ? 0
        : file?._tag === "Ok"
          ? file.value.tasks.filter((task) => !task.deleted).length
          : undefined;
    return {
      notes,
      otherFiles: paths.length - notes,
      published: this.publishedNotes().length,
      ...(tasks === undefined ? {} : { tasks }),
    };
  }

  /**
   * Forgets what is kept no longer: files in the trash for 30 days, the
   * versions of an attachment, a canvas or the task store saved 30 days ago, except
   * the newest, every version of a file that left the trash, and the changes and
   * reports logged 90 days ago. Until then a note's versions stay, also once
   * it is renamed to something else. Attachments themselves are in R2, which
   * every vault shares by content: the daily cleanup deletes those
   * (cleanup/cleanup-object.ts).
   */
  private purge(): void {
    this.forgetOldChanges();
    const since = this.since();
    this.sql.exec("DELETE FROM trash WHERE deleted_at < ?", since);
    this.publishing.purge();
    this.sql.exec(
      `DELETE FROM history WHERE ${PASSES} AND saved_at < ?
       AND seq NOT IN (SELECT MAX(seq) FROM history GROUP BY path)`,
      taskStorePath,
      since,
    );
    this.sql.exec(`DELETE FROM history WHERE ${LEFT_BEHIND}`, since);
  }

  /**
   * The vault's part of the daily cleanup (清理): forgets what is kept no
   * longer, which would otherwise wait for someone to delete a file or look at
   * the past. Gives how many history versions of files that left the trash went.
   */
  cleanUp(): number {
    return this.ctx.storage.transactionSync(() => {
      const { count } = this.sql
        .exec<{ count: number }>(
          `SELECT COUNT(*) AS count FROM history WHERE ${LEFT_BEHIND}`,
          this.since(),
        )
        .one();
      this.purge();
      return count;
    });
  }

  /**
   * The first `limit` of the attachments the vault uses, by their hashes after
   * `after`, in order, and whether there are more: those at a path, in the trash, or in the
   * history of a file that is at its path or in the trash. What `purge` takes
   * away the next time it runs uses nothing any more.
   * For the daily cleanup (清理), which asks, and says when the vault was
   * deleted, if it is; nothing here changes.
   */
  attachmentsInUse(
    after: string,
    limit: number,
    deletedAt?: number,
  ): { hashes: ContentHash[]; more: boolean } {
    const since = this.since(deletedAt);
    const hashes = this.sql
      .exec<{ hash: string }>(
        `SELECT hash FROM (
           SELECT hash FROM files WHERE kind = 'file' AND text IS NULL
           UNION SELECT hash FROM trash WHERE text IS NULL AND deleted_at >= ?
           UNION SELECT hash FROM history WHERE text IS NULL AND NOT ${LEFT_BEHIND}
             AND (saved_at >= ? OR seq IN (SELECT MAX(seq) FROM history GROUP BY path))
         ) WHERE hash > ? ORDER BY hash LIMIT ?`,
        since,
        since,
        since,
        after,
        limit + 1,
      )
      .toArray()
      .map(({ hash }) => hash);
    return { hashes: hashes.slice(0, limit), more: hashes.length > limit };
  }

  /** The version `id` of the file at `path`, when there is such a file and version. */
  private versionRow(path: NotePath, id: string): HistoryRow | undefined {
    if (this.row(path)?.kind !== "file" || !/^\d+$/.test(id)) return undefined;
    return this.sql
      .exec<HistoryRow>("SELECT * FROM history WHERE seq = ? AND path = ?", Number(id), path)
      .toArray()[0];
  }

  /** Every file's path. */
  private filePaths(): NotePath[] {
    return this.sql
      .exec<{ path: string }>("SELECT path FROM files WHERE kind = 'file'")
      .toArray()
      .map((row) => storedPath(row.path));
  }

  /**
   * The notes whose links `plan` may change, at their paths before it:
   * those that move, and those the link index has a link of named as a
   * file that moves. Notes not in UTF-8 have no text here and are left out.
   */
  private notesToCheck(plan: MovePlan): NoteToCheck[] {
    const paths = new Set<string>([
      ...notesMovedBy(plan),
      ...this.notesNaming([...namesAMoveChanges(plan)]),
    ]);
    return [...paths].flatMap((path) => {
      const text = this.row(path)?.text;
      return text === null || text === undefined ? [] : [{ path: storedPath(path), text }];
    });
  }

  /** The notes the link index has a link of with one of `names` (`linkNameOf`). */
  private notesNaming(names: readonly string[]): Set<string> {
    const paths = new Set<string>();
    // A query binds at most 100 values.
    for (let start = 0; start < names.length; start += 90) {
      const some = names.slice(start, start + 90);
      const rows = this.sql
        .exec<{ source: string }>(
          `SELECT DISTINCT source FROM links WHERE name IN (${some.map(() => "?").join(", ")})`,
          ...some,
        )
        .toArray();
      for (const row of rows) paths.add(row.source);
    }
    return paths;
  }

  /** The notes that may link to any of the files at `paths` (`ServerVault.mayLinkTo`). */
  mayLinkTo(paths: readonly NotePath[]): NotePath[] {
    return [...this.notesNaming([...new Set(paths.map(linkNameOf))])].map(storedPath);
  }

  /**
   * The canvases kept in R2 `large` does not know yet, each content once, in
   * the order of `byPath`: one stored before canvases kept their text here,
   * not UTF-8, or over a note's limit.
   */
  private canvasesInR2(large: ReadonlyMap<ContentHash, CanvasToCheck["content"]>): ContentHash[] {
    const rows = this.sql
      .exec<{ path: string; hash: string }>(
        `SELECT path, hash FROM files WHERE kind = 'file' AND text IS NULL AND ${A_CANVAS}`,
      )
      .toArray();
    const hashes = new Set(rows.toSorted(byPath).map(({ hash }) => hash));
    return [...hashes].filter((hash) => !large.has(hash));
  }

  /**
   * Reads the canvases R2 holds under `hashes`, for a move to rewrite. One
   * whose text the vault keeps now is put here, as its next write would, at
   * the version it has: a vault may hold many from before, too much for the
   * object's memory together. The others go into `large`, as long as there is
   * room for them (`roomForCanvases`); one there is none for, or that R2 does
   * not give, has no content there, and is told of as not rewritten.
   */
  private async readCanvases(
    hashes: readonly ContentHash[],
    large: Map<ContentHash, CanvasToCheck["content"]>,
    hasRoom: (size: number) => boolean,
  ): Promise<void> {
    const limits = this.env.TEST_SIZE_LIMITS ?? SIZE_LIMITS;
    for (const hash of hashes) {
      large.set(hash, undefined);
      const got = await fromPromise(
        async () => {
          const object = await this.env.ATTACHMENTS.get(hash);
          if (object === null) return undefined;
          if (object.size <= limits.note || hasRoom(object.size)) {
            return new Uint8Array(await object.arrayBuffer());
          }
          await object.body.cancel();
          return undefined;
        },
        () => undefined,
      );
      if (got._tag === "Err" || got.value === undefined) continue;
      const content = canvasContent(got.value);
      if (typeof content === "string" && got.value.byteLength <= limits.note) {
        this.sql.exec(
          `UPDATE files SET text = ? WHERE hash = ? AND text IS NULL AND ${A_CANVAS}`,
          content,
          hash,
        );
      } else if (got.value.byteLength > limits.note || hasRoom(got.value.byteLength)) {
        // Room for one over a note's limit was made before it was read.
        large.set(hash, content);
      }
    }
  }

  /**
   * Every canvas, for `rewriteCanvases`: one row at a time, so that they are
   * not in memory together. `large` holds those kept in R2, by hash.
   */
  private *canvases(
    large: ReadonlyMap<ContentHash, CanvasToCheck["content"]>,
  ): Generator<CanvasToCheck> {
    const paths = this.sql
      .exec<{ path: string }>(`SELECT path FROM files WHERE kind = 'file' AND ${A_CANVAS}`)
      .toArray();
    for (const { path } of paths) {
      const row = this.row(path);
      yield { path: storedPath(path), content: row?.text ?? large.get(row?.hash ?? "") };
    }
  }

  /**
   * Renames everything at or inside `from` to sit at or inside `to`: one range,
   * no LIKE. The history of a file that is not there any more stays where it
   * was, as the file does in the trash, which puts it back there.
   */
  private moveRows(from: NotePath, to: NotePath): void {
    // Everything inside sorts between "<from>/" and "<from>0" ('0' follows '/').
    for (const [table, column, only = ""] of [
      // Before the files, by which it tells which to move.
      ["history", "path", "AND path IN (SELECT path FROM files WHERE kind = 'file')"],
      ["files", "path"],
      ["links", "source"],
      ["publishing_attempts", "note"],
      ["publishing_claims", "note"],
    ] as const) {
      this.sql.exec(
        `UPDATE ${table} SET ${column} = ? || substr(${column}, length(?) + 1)
         WHERE (${column} = ? OR (${column} > ? AND ${column} < ?)) ${only}`,
        to,
        from,
        from,
        `${from}/`,
        `${from}0`,
      );
    }
  }

  list(): Listing {
    const entries = this.sql
      .exec<Omit<FileRow, "text"> & { has_text: number }>(
        "SELECT path, kind, version, hash, modified_at, title, text IS NOT NULL AS has_text FROM files ORDER BY path",
      )
      .toArray()
      .map((row): ListEntry =>
        row.kind === "directory"
          ? { kind: "folder", path: storedPath(row.path) }
          : {
              kind: "file",
              path: storedPath(row.path),
              version: row.version,
              hash: row.hash ?? "",
              ...(row.modified_at === null ? {} : { modifiedAt: row.modified_at }),
              ...toldTitle(row.path, row.has_text === 1, row.title),
            },
      );
    return { entries, cursor: this.cursor() };
  }

  /**
   * Forgets the changes made 90 days ago (`CHANGES_KEPT_MS`), and those
   * logged before changes had a time. The newest change stays whatever its
   * age: the cursor counts to it, and a client that saw it still follows on.
   * Changes are logged in time order, so the ones forgotten are the oldest.
   * The reports made 90 days ago go too. `purge` runs it, and so does each
   * read of the logs, which a vault no one writes to would not purge.
   */
  private forgetOldChanges(): void {
    const keptFrom = changesKeptSince(Date.now());
    this.sql.exec(
      `DELETE FROM changes WHERE seq < COALESCE(
         (SELECT MIN(seq) FROM changes WHERE at >= ?),
         (SELECT MAX(seq) FROM changes))`,
      keptFrom,
    );
    this.sql.exec("DELETE FROM reports WHERE at < ?", keptFrom);
  }

  /**
   * The changes after `cursor`; undefined when this vault never gave that
   * cursor, or the changes after it are forgotten.
   */
  changesSince(cursor: string): Changes | undefined {
    this.forgetOldChanges();
    const seen = Number(cursor);
    const last = Number(this.cursor());
    const oldest = this.sql
      .exec<{ seq: number | null }>("SELECT MIN(seq) AS seq FROM changes")
      .one().seq;
    if (!/^\d+$/.test(cursor) || seen > last || seen < (oldest ?? 1) - 1) return undefined;
    const changes = this.sql
      .exec<{ seq: number; event: string }>(
        "SELECT seq, event FROM changes WHERE seq > ? ORDER BY seq",
        seen,
      )
      .toArray()
      .map(
        (row): ChangeEvent =>
          parseChangeEvent(JSON.parse(row.event)) ??
          panic(`The logged change ${row.seq} is broken.`),
      );
    return { changes, cursor: String(last) };
  }

  /**
   * The notes holding `query`, ignoring case. Three characters or more go
   * through the trigram index; shorter ones (a two-character Chinese word)
   * scan every note's text with `lower` and `instr`, as LIKE caps its
   * pattern at 50 bytes. Either way `searchNotes` confirms each candidate
   * and cuts the snippets.
   */
  search(query: string): SearchHit[] {
    if (query === "") return [];
    const candidates =
      characterCount(query) >= TRIGRAM_LENGTH
        ? this.sql
            .exec<{ path: string; text: string }>(
              "SELECT path, text FROM note_search WHERE note_search MATCH ?",
              `"${query.replaceAll('"', '""')}"`,
            )
            .toArray()
        : // SQLite's lower() folds ASCII only: a short query scans every note
          // and `searchNotes` folds case as JavaScript does.
          this.sql
            .exec<{ path: string; text: string }>(
              `SELECT path, text FROM files WHERE text IS NOT NULL AND ${A_NOTE}`,
            )
            .toArray();
    return searchNotes(
      candidates.map((row) => ({ path: storedPath(row.path), text: row.text })),
      query,
    );
  }

  /** Where the content of the file at `path` is, and its version. */
  read(path: NotePath): Outcome<StoredRead> {
    const row = this.row(path);
    if (row?.kind !== "file" || row.hash === null) return refused("not_found");
    return done({ version: row.version, hash: row.hash, text: row.text });
  }

  /** The history of the file at `path`, newest first, with who saved each version. */
  history(path: NotePath): Outcome<SavedVersion[]> {
    if (this.row(path)?.kind !== "file") return refused("not_found");
    this.purge();
    const versions = this.sql
      .exec<HistoryRow>(
        "SELECT seq, saved_at, hash, device FROM history WHERE path = ? ORDER BY seq DESC",
        path,
      )
      .toArray()
      .map((row) => ({
        id: String(row.seq),
        savedAt: row.saved_at,
        hash: row.hash,
        device: row.device,
      }));
    return done(versions);
  }

  /** Where the content of the version `id` of the file at `path` is. */
  readVersion(path: NotePath, id: string): Outcome<StoredContent> {
    this.purge();
    const row = this.versionRow(path, id);
    if (row === undefined) return refused("not_found");
    return done({ hash: row.hash, text: row.text });
  }

  /**
   * Puts the version `id` back as the content of the file at `path`, if it
   * is still at `expected`; a note's task lines say what their tasks do now.
   */
  restoreVersion(
    path: NotePath,
    id: string,
    expected: ServerVersion,
    device = "",
  ): Outcome<Written> {
    return this.ctx.storage.transactionSync(() => {
      this.purge();
      const restored = this.versionRow(path, id);
      const row = this.row(path);
      if (restored === undefined || row === undefined) return refused("not_found");
      if (row.version !== expected) return refused("version_conflict", { current: row.version });
      const tasks = this.row(taskStorePath)?.text ?? undefined;
      const text =
        restored.text === null || !isNote(path)
          ? restored.text
          : withTasksNow(path, restored.text, tasks);
      const hash =
        text === restored.text || text === null ? restored.hash : sha256HexNow(encodeUtf8(text));
      const written = this.storeFile(path, hash, text, device, true);
      this.log({ type: "write", path, ...written, reason: "edit" }, device);
      return done(written);
    });
  }

  /**
   * The files in the trash, the most recently deleted first; `openings` with
   * the first words of each note, which only a Kushi app is told.
   */
  trash({ openings = false }: { readonly openings?: boolean } = {}): TrashedFile[] {
    this.purge();
    const text = openings
      ? `CASE WHEN ${A_NOTE} THEN substr(text, 1, ${OPENING_SCAN}) END`
      : "NULL";
    return this.sql
      .exec<TrashRow>(
        `SELECT seq, path, deleted_at, hash, ${text} AS text FROM trash ORDER BY seq DESC`,
      )
      .toArray()
      .map((row) => {
        const path = storedPath(row.path);
        const opening = openingOf(path, row.text ?? undefined);
        const keptUntil = this.keptUntil(row.deleted_at);
        const told = {
          id: String(row.seq),
          path,
          deletedAt: row.deleted_at,
          hash: row.hash,
          ...(keptUntil === undefined ? {} : { keptUntil }),
        };
        return opening === undefined ? told : { ...told, opening };
      });
  }

  /** The row of the file `id` in the trash, while it is there. */
  private trashRow(id: string): TrashRow | undefined {
    this.purge();
    return /^\d+$/.test(id)
      ? this.sql.exec<TrashRow>("SELECT * FROM trash WHERE seq = ?", Number(id)).toArray()[0]
      : undefined;
  }

  /** Where the content of the file `id` in the trash is. */
  readTrashed(id: string): Outcome<StoredContent> {
    const trashed = this.trashRow(id);
    return trashed === undefined
      ? refused("not_in_trash")
      : done({ hash: trashed.hash, text: trashed.text });
  }

  /**
   * Puts the file `id` back from the trash where it was; with `rename`, under
   * the first name that is free beside what stands there now.
   */
  restoreTrashed(
    id: string,
    device = "",
    { rename = false }: RestoreTrashedOptions = {},
  ): Outcome<Untrashed> {
    return this.ctx.storage.transactionSync(() => {
      const trashed = this.trashRow(id);
      if (trashed === undefined) return refused("not_in_trash");
      const original = storedPath(trashed.path);
      const path = rename
        ? nextFreePath(original, (each) => this.row(each) !== undefined)
        : original;
      const place = this.placeFor(path);
      if (place._tag === "Err") return refused(place.error.error, { path });
      this.addFolders(place.value, device);
      this.publishing.restored(trashed.seq, path);
      const written = this.storeFile(path, trashed.hash, trashed.text, device, true);
      // Only now: in neither place, the file would leave its history behind.
      this.sql.exec("DELETE FROM trash WHERE seq = ?", trashed.seq);
      this.log({ type: "create", entry: { kind: "file", path, ...written } }, device);
      return done({ path, ...written });
    });
  }

  /**
   * The notes among `paths` with their text, read in one query: a page of a
   * batch read, which the API streams page by page. Keep `paths` within
   * READ_PAGE, as SQLite binds at most 100 values a statement here.
   */
  readNotes(paths: readonly NotePath[]): ReadNote[] {
    if (paths.length === 0) return [];
    if (paths.length > READ_PAGE) return panic(`A page of a batch read holds ${READ_PAGE} paths.`);
    return this.sql
      .exec<FileRow>(
        `SELECT path, version, hash, text FROM files
         WHERE kind = 'file' AND text IS NOT NULL AND ${A_NOTE} AND path IN (${paths.map(() => "?").join(", ")})`,
        ...paths,
      )
      .toArray()
      .map((row) => ({
        path: storedPath(row.path),
        text: row.text ?? "",
        version: row.version,
        hash: row.hash ?? "",
      }));
  }

  async write(
    path: NotePath,
    content: Uint8Array<ArrayBuffer>,
    expected: ServerVersion,
    device = "",
  ): Promise<Outcome<Written>> {
    return this.writeStored(path, await this.prepare(path, content), expected, device);
  }

  /**
   * Writes the attachment already in R2 under `hash` as the content of the
   * file at `path`, if it is still at `expected`.
   */
  writeAttachment(
    path: NotePath,
    hash: ContentHash,
    expected: ServerVersion,
    device = "",
  ): Outcome<Written> {
    return this.writeStored(path, { hash, text: null }, expected, device);
  }

  private writeStored(
    path: NotePath,
    { hash, text }: StoredContent,
    expected: ServerVersion,
    device: string,
  ): Outcome<Written> {
    return this.ctx.storage.transactionSync(() => {
      const row = this.row(path);
      if (row?.kind !== "file") return refused("not_found");
      if (row.version !== expected) return refused("version_conflict", { current: row.version });
      const written = this.storeFile(path, hash, text, device);
      this.log({ type: "write", path, ...written, reason: "edit" }, device);
      return done(written);
    });
  }

  /** Creates a file at `path`; with `conflictOf`, a conflict copy (衝突副本) of that file. */
  async create(
    path: NotePath,
    content: Uint8Array<ArrayBuffer>,
    device = "",
    conflictOf?: NotePath,
  ): Promise<Outcome<Written>> {
    return this.createStored(path, await this.prepare(path, content), device, conflictOf);
  }

  /** Creates a file at `path` holding the attachment already in R2 under `hash`, as `create`. */
  createAttachment(
    path: NotePath,
    hash: ContentHash,
    device = "",
    conflictOf?: NotePath,
  ): Outcome<Written> {
    return this.createStored(path, { hash, text: null }, device, conflictOf);
  }

  private createStored(
    path: NotePath,
    { hash, text }: StoredContent,
    device: string,
    conflictOf: NotePath | undefined,
  ) {
    return this.ctx.storage.transactionSync((): Outcome<Written> => {
      const place = this.placeFor(path);
      if (place._tag === "Err") return place;
      this.addFolders(place.value, device);
      const written = this.storeFile(path, hash, text, device, true);
      const entry = { kind: "file" as const, path, ...written };
      this.log(
        conflictOf === undefined
          ? { type: "create", entry }
          : { type: "create", entry, conflictOf },
        device,
      );
      return done(written);
    });
  }

  /**
   * Appends (追加) `text` to the end of the section `heading` opens in the
   * note at `path` (`appendToSection`), creating the note, and the folders
   * above it, when there is none; all in one transaction, so no other write
   * comes in between. `actor` is who appends (`actorOf`): with an
   * `idempotencyKey`, an append that actor already made with that key
   * in the last 30 days is answered as it was, and nothing is appended.
   * Something other than a note with text at `path` (a folder, a note not
   * in UTF-8) is already_exists.
   */
  append(
    path: NotePath,
    heading: Heading | undefined,
    text: string,
    actor: string,
    idempotencyKey?: string,
  ): Outcome<AppendResult> {
    return this.ctx.storage.transactionSync(() => {
      const kept = this.keptAnswer(actor, idempotencyKey);
      if (kept !== undefined) return done(appendResultOf(kept));
      const row = this.row(path);
      if (row !== undefined && (row.kind !== "file" || row.text === null)) {
        return refused("already_exists");
      }
      const place = row === undefined ? this.placeFor(path) : done([]);
      if (place._tag === "Err") return place;
      const appended = appendToSection(row?.text ?? undefined, heading, text);
      const written = this.putText(path, appended.text, place.value, appended.created, actor);
      const result: AppendResult = {
        version: written.version,
        hash: written.hash,
        created: appended.created,
        headingAdded: appended.headingAdded,
      };
      this.keepAnswer(actor, idempotencyKey, JSON.stringify(result));
      return done(result);
    });
  }

  /**
   * Stores `text`, made here from what is at `path`, there: over that file,
   * or with `created` as a new one, the `missing` folders above it made too.
   * `fresh` starts a new history version (`storeFile`).
   */
  private putText(
    path: NotePath,
    text: string,
    missing: readonly NotePath[],
    created: boolean,
    actor: string,
    fresh = created,
  ): StoredWrite {
    this.addFolders(missing, actor);
    const written = this.storeFile(path, sha256HexNow(encodeUtf8(text)), text, actor, fresh);
    this.log(
      created
        ? { type: "create", entry: { kind: "file", path, ...written } }
        : { type: "write", path, ...written, reason: "edit" },
      actor,
    );
    return written;
  }

  /**
   * What was answered (`keepAnswer`) to what `credential` sent with `key` in
   * the last 30 days; undefined when nothing was, or it came with no key.
   */
  private keptAnswer(credential: string, key: string | undefined): string | undefined {
    this.sql.exec("DELETE FROM appends WHERE appended_at < ?", Date.now() - APPEND_KEPT_MS);
    if (key === undefined) return undefined;
    return this.sql
      .exec<{ result: string }>(
        "SELECT result FROM appends WHERE credential = ? AND key = ?",
        credential,
        key,
      )
      .toArray()[0]?.result;
  }

  /** Keeps `answer` for when `credential` sends the same again with `key`, if it came with one. */
  private keepAnswer(credential: string, key: string | undefined, answer: string): void {
    if (key === undefined) return;
    this.sql.exec(
      "INSERT INTO appends (credential, key, appended_at, result) VALUES (?, ?, ?, ?)",
      credential,
      key,
      Date.now(),
      answer,
    );
  }

  /**
   * Adds an open task to the task store (任務庫), which it makes when there
   * is none, under the task `parent` when that is given. With an `idempotencyKey`, a task `author` already added with that
   * key in the last 30 days is answered as it was then, and none is added.
   */
  async addTask(
    task: {
      readonly title: string;
      readonly day: Day | null;
      readonly description: string;
      readonly parent: string | null;
    },
    author: TaskAuthor,
    idempotencyKey?: string,
  ): Promise<TaskOutcome> {
    const id = crypto.randomUUID();
    const change = (file: TasksFile, newStamp: () => ChangeStamp) => {
      const parent = parentThere(file, task.parent);
      return parent._tag === "Err"
        ? parent
        : ok({ file: addTask(file, { id, ...task }, newStamp()) });
    };
    // No actor has this prefix, so a key an append came with too is another one here.
    const credential = `add_task:${author.actor}`;
    return this.changeTasks(id, author, change, { credential, key: idempotencyKey });
  }

  /**
   * Edits the task `id`, as one change, with one more for each task below it
   * that is finished with it (`updateTaskIn`); when it is like that already,
   * nothing is written. Linked to a folder, its main note is written in the
   * same transaction.
   */
  async updateTask(id: string, update: TaskUpdate, author: TaskAuthor): Promise<TaskOutcome> {
    // Kept in R2, so read before the transaction; only a link needs them.
    const settings =
      typeof update.edit.folder === "string" ? await this.settings() : ok(emptySettingsFile);
    const vault = (): LinkingVault => ({
      entries: this.sql
        .exec<{ path: string; kind: string }>("SELECT path, kind FROM files")
        .toArray()
        .map(({ path, kind }) => ({ path: storedPath(path), isFolder: kind === "directory" })),
      textOf: (path) => this.row(path)?.text ?? undefined,
      settings,
    });
    return this.changeTasks(id, author, (file, newStamp) =>
      updateTaskIn(file, id, update, newStamp, vault),
    );
  }

  /** The settings that go with the vault; those of a vault with no settings file when there is none. */
  private async settings(): AsyncResult<SettingsFile, SettingsProblem> {
    const row = this.row(settingsPath);
    if (row === undefined || row.hash === null) return ok(emptySettingsFile);
    const text = row.text ?? (await this.smallTextInR2(row.hash));
    const read = text === undefined ? undefined : parseSettingsFile(text);
    if (read?._tag === "Ok") return read;
    return err({
      error:
        read?.error._tag === "NewerSettingsFile"
          ? "newer_settings_file"
          : "unreadable_settings_file",
    });
  }

  private get publishing() {
    return publishingStore(this.sql);
  }

  /** The vault's GitHub token (GitHub 金鑰), for the Worker alone. */
  gitHubToken(): GitHubToken | undefined {
    return this.publishing.token();
  }

  /** Keeps `token` in place of the one there was; undefined for none. */
  setGitHubToken(token: GitHubToken | undefined): void {
    this.ctx.storage.transactionSync(() => this.publishing.setToken(token));
  }

  /**
   * What publishing (發布) the note at `path` as `body` says comes to, and
   * takes; undefined when there is no such note, or the settings cannot be
   * read, and `imagesFailed` when R2 does not tell of its images.
   */
  async toPublish(
    path: NotePath,
    body: PublishBody,
  ): Promise<
    | {
        readonly publication: Publication;
        readonly repo: string;
        readonly branch: string;
        readonly token: GitHubToken | undefined;
        readonly attempts: readonly Attempt[];
        /** Of the article to update; undefined when the note is to be published for the first time. */
        readonly article: PublishedArticle | undefined;
        /** The hashes git has of the images, by their own, as far as they are known. */
        readonly blobs: ReadonlyMap<ContentHash, string>;
      }
    | "imagesFailed"
    | undefined
  > {
    /** How many bytes the images asked about are, by their hash. */
    const sizes = new Map<ContentHash, number>();
    const hashOf = (image: NotePath) => this.row(image)?.hash ?? undefined;
    const placeOf = (text: string) => publishedAt(text)?.to;
    const asItIs = async () => {
      const read = await this.settings();
      const text = isNote(path) ? this.row(path)?.text : undefined;
      if (read._tag === "Err" || typeof text !== "string") return undefined;
      const settings = read.value.publishing;
      const to = placeOf(text);
      const article =
        body.update !== undefined && to !== undefined
          ? this.publishing.article(settings.repo, to)
          : undefined;
      const publication = publicationOf({
        ...body,
        article,
        path,
        text,
        settings,
        answers: new Map(Object.entries(body.answers)),
        // A note without images needs none of them.
        files: linkedFilesOfPaths(text.includes("![") ? this.filePaths() : []),
        content: (image) => {
          const hash = hashOf(image);
          const size = hash === undefined ? undefined : sizes.get(hash);
          return hash === undefined || size === undefined ? undefined : { hash, size };
        },
      });
      return { publication, settings, article, to };
    };
    let now = await asItIs();
    // More of them than may be sent stop it whatever they are.
    const hashes = (now?.publication.images ?? [])
      .slice(0, MAX_IMAGES)
      .map((it) => hashOf(it.path));
    for (const hash of new Set(hashes)) {
      if (hash === undefined) continue;
      const stored = await fromPromise(
        () => this.env.ATTACHMENTS.head(hash),
        () => "imagesFailed" as const,
      );
      if (stored._tag === "Err") return stored.error;
      if (stored.value !== null) sizes.set(hash, stored.value.size);
    }
    // All of it again: R2 took a while, and what is given is of one moment.
    if (sizes.size > 0) now = await asItIs();
    if (now === undefined) return undefined;
    const { publication, settings, article, to } = now;
    const known = hashes.flatMap((hash) => {
      const blob = hash === undefined ? undefined : this.publishing.blobOf(hash);
      return hash === undefined || blob === undefined ? [] : [[hash, blob] as const];
    });
    return {
      publication,
      repo: settings.repo,
      branch: settings.branch,
      token: this.publishing.token(),
      // For the first time too: one that took down what was there may not be known to have.
      attempts: this.publishing.attempts(settings.repo, path, to ?? publication.to),
      article,
      blobs: new Map(known),
    };
  }

  /**
   * What is known of the article the note at `path` is published as;
   * undefined when it is not, and `unknown` when the settings cannot be read. With it, the
   * images of the note to work out what git calls them (`keepGitBlob`), where that tells
   * whether they are what was sent: for an article from before this was kept.
   */
  async publishedArticle(
    path: NotePath,
  ): Promise<
    | { readonly article: ArticleBody; readonly unknown: readonly ContentHash[] }
    | "unknown"
    | undefined
  > {
    const read = await this.settings();
    const text = isNote(path) ? this.row(path)?.text : undefined;
    const to = typeof text === "string" ? publishedAt(text)?.to : undefined;
    if (typeof text !== "string" || to === undefined) return undefined;
    if (read._tag === "Err") return "unknown";
    const settings = read.value.publishing;
    const { files, ...first } = this.publishing.article(settings.repo, to);
    const isUnknown = files?.some((file) => file.path !== to && file.hash === undefined) === true;
    const images = isUnknown
      ? publicationOf({
          ...{ path, text, settings, day: "", name: "", answers: new Map() },
          article: { files },
          files: linkedFilesOfPaths(this.filePaths()),
          content: () => undefined,
        }).images.slice(0, MAX_IMAGES)
      : [];
    return {
      article: { repo: settings.repo, to, ...(files === undefined ? {} : { files }), ...first },
      unknown: images.flatMap((image) => {
        const hash = this.row(image.path)?.hash ?? undefined;
        return hash === undefined || this.publishing.blobOf(hash) !== undefined ? [] : [hash];
      }),
    };
  }

  /** Keeps that git calls the content `hash` `blob`. */
  keepGitBlob(hash: ContentHash, blob: string): void {
    this.publishing.keepBlob(hash, blob);
  }

  /** Has the note at `path`, and its article, published by one request alone, which has what this gives; undefined while another is. */
  claimPublishing(path: NotePath): string | undefined {
    const text = this.row(path)?.text;
    return this.publishing.claim(
      path,
      typeof text === "string" ? publishedAt(text)?.to : undefined,
    );
  }

  /** Keeps the note `claim` is for to its request for as long again; false when it is not any more. */
  renewPublishing(claim: string): boolean {
    return this.publishing.renew(claim);
  }

  /** The request that has `claim` is done with the note at `path`; whether a try of it may still have published it. */
  releasePublishing(claim: string, path: NotePath): Promise<boolean> {
    return this.isPublishingUnfinished(storedPath(this.publishing.release(claim) ?? path));
  }

  /** Whether the end of a try to publish the note at `path` is not known, in the repo the settings name. */
  async isPublishingUnfinished(path: NotePath): Promise<boolean> {
    const read = await this.settings();
    const repo = read._tag === "Ok" ? read.value.publishing.repo : "";
    return this.publishing.attempts(repo, path).length > 0;
  }

  /**
   * Right before the branch is asked to take the commit of `attempt`: keeps
   * it, to find out later should its end not be known. Or says why it is not
   * to be asked: the note, or who publishes it, is not as it was.
   */
  async beginPublishing(
    claim: string,
    path: NotePath,
    body: PublishBody,
    attempt: NewAttempt,
  ): Promise<PublishingProblem | undefined> {
    const now = await this.toPublish(path, body);
    if (now === "imagesFailed") return now;
    if (now?.publication.hash !== body.hash || now.publication.obstacles.length > 0) {
      return "outdated";
    }
    if (!this.publishing.renew(claim)) return "underWay";
    this.publishing.begin(path, attempt);
    return undefined;
  }

  /** The notes that say they are published, each with where: all of them, or those at or below `path`. */
  private publishedNotes(path?: NotePath): { readonly path: NotePath; readonly to: string }[] {
    const inside = path === undefined ? "" : "AND (path = ? OR (path > ? AND path < ?))";
    return this.sql
      .exec<{ path: string; text: string }>(
        `SELECT path, text FROM files WHERE instr(text, ?) > 0 ${inside} ORDER BY path`,
        PUBLISHED_TO,
        ...(path === undefined ? [] : [path, `${path}/`, `${path}0`]),
      )
      .toArray()
      .flatMap((row) => {
        const note = storedPath(row.path);
        const at = isNote(note) ? publishedAt(row.text) : undefined;
        return at === undefined ? [] : [{ path: note, to: at.to }];
      });
  }

  /** Those at or below `path`. */
  publishedInside(path: NotePath): NotePath[] {
    return this.publishedNotes(path).map((note) => note.path);
  }

  /**
   * What taking down (取消發布) the article of the note at `path` goes by;
   * undefined when there is no such note, or the settings cannot be read.
   */
  async toUnpublish(path: NotePath): Promise<
    | {
        /** Where the note says it is published; undefined when it is not. */
        readonly at: PublishedAt | undefined;
        readonly repo: string;
        readonly branch: string;
        readonly token: GitHubToken | undefined;
        readonly attempts: readonly Attempt[];
        readonly article: PublishedArticle;
        /** The files of every other article known, as far as they are in the same folder. */
        readonly ofOthers: readonly string[];
        readonly name: string | undefined;
        readonly changes: NewAttempt["changes"];
      }
    | undefined
  > {
    const read = await this.settings();
    const text = isNote(path) ? this.row(path)?.text : undefined;
    if (read._tag === "Err" || typeof text !== "string") return undefined;
    const settings = read.value.publishing;
    const { repo, branch } = settings;
    const at = publishedAt(text);
    const attempts = this.publishing.attempts(repo, path, at?.to);
    const known = { at, repo, branch, token: this.publishing.token(), attempts };
    if (at === undefined) {
      return { ...known, article: {}, ofOthers: [], name: undefined, changes: [] };
    }
    const folder = at.to.slice(0, at.to.lastIndexOf("/"));
    const article = this.publishing.article(repo, at.to);
    return {
      ...known,
      article,
      ofOthers: [
        ...this.publishing.ofOthers(repo, at.to, folder),
        ...this.publishedNotes().flatMap(({ to }) =>
          to !== at.to && to.startsWith(`${folder}/`) ? [to] : [],
        ),
      ],
      ...unpublishingOf({
        ...{ path, text, settings, article },
        filled: this.publishing.filled(repo, at.to),
      }),
    };
  }

  /** As `beginPublishing`, right before the branch is asked to take the commit that takes the article down. */
  async beginUnpublishing(
    claim: string,
    path: NotePath,
    attempt: NewAttempt,
  ): Promise<PublishingProblem | undefined> {
    const read = await this.settings();
    if (read._tag === "Err") return "outdated";
    const { repo, branch } = read.value.publishing;
    const to = publishedAt(this.row(path)?.text ?? "")?.to;
    if (to !== attempt.to || repo !== attempt.repo || branch !== attempt.branch) return "outdated";
    if (!this.publishing.renew(claim)) return "underWay";
    this.publishing.begin(path, attempt);
    return undefined;
  }

  /** The branch did not take `commit`, and will not any more. */
  forgetPublishing(commit: string): void {
    this.publishing.forget(commit);
  }

  /**
   * The branch has the commit of `attempt`: keeps what was sent, or forgets
   * it once that is taken down, and gives the note its properties, or takes them out, wherever it is by now and whatever was written in
   * it since. False when it is gone: back from the trash, the next try gives
   * them.
   */
  finishPublishing(attempt: NewAttempt, actor: string): boolean {
    return this.ctx.storage.transactionSync(() => {
      const note = this.publishing.noteOf(attempt.commit);
      // Another request found it done and did this: what was sent there since stays.
      if (note === undefined) return true;
      if (attempt.takesDown === true) this.publishing.takenDown(attempt);
      else this.publishing.sent(attempt);
      const row = this.row(note);
      if (typeof row?.text !== "string") return false;
      this.publishing.forget(attempt.commit);
      const text = withProperties(row.text, attempt.changes);
      // A version of its own, so that the one before stays in the history: what is typed meanwhile was typed in that.
      if (text !== row.text) this.putText(storedPath(row.path), text, [], false, actor, true);
      return true;
    });
  }

  /** The notes that may be main notes (主筆記): each `README.md` in a folder, in any case. */
  mainNotes(): NotePath[] {
    return this.sql
      .exec<{ path: string }>(
        "SELECT path FROM files WHERE kind = 'file' AND lower(substr(path, -10)) = '/readme.md'",
      )
      .toArray()
      .map(({ path }) => storedPath(path));
  }

  /**
   * Puts the tasks as `change` leaves them in place of the tasks file, read
   * and written in one transaction with the main note that goes with them, so
   * changes made at the same time are all kept; gives the task `id` as it is
   * then. When `change` cannot be made, or a file cannot be read or is over a
   * note's size, before or after, all stays as it is. What was answered to
   * the `key` of `once` is answered again. `fromR2` is what
   * R2 holds under a hash, for a file whose text is not kept here.
   */
  private async changeTasks(
    id: string,
    author: TaskAuthor,
    change: (file: TasksFile, newStamp: () => ChangeStamp) => Result<ChangedTasks, TaskProblem>,
    once?: { readonly credential: string; readonly key: string | undefined },
    fromR2?: { readonly hash: ContentHash; readonly text: string },
  ): Promise<TaskOutcome> {
    const refuse = (error: TaskProblem): TaskOutcome => ({ _tag: "Err", error });
    const limit = (this.env.TEST_SIZE_LIMITS ?? SIZE_LIMITS).note;
    const outcome = this.ctx.storage.transactionSync((): TaskOutcome | { inR2: ContentHash } => {
      const kept = once === undefined ? undefined : this.keptAnswer(once.credential, once.key);
      if (kept !== undefined) return { _tag: "Ok", value: addedTaskOf(kept) };
      const row = this.row(taskStorePath);
      if (row !== undefined && row.hash === null) return refuse({ error: "already_exists" });
      const stored = row?.text ?? (row?.hash === fromR2?.hash ? fromR2?.text : undefined);
      if (row?.hash != null && stored === undefined) return { inR2: row.hash };
      const place = row === undefined ? this.placeFor(taskStorePath) : done([]);
      if (place._tag === "Err") return refuse({ error: "already_exists" });
      const read = stored === undefined ? ok(emptyTasksFile) : parseTasksFile(stored);
      if (read._tag === "Err") return refuse(problemOf(read.error));
      const at = new Date();
      const newStamp = () => ({ at, changeId: crypto.randomUUID(), by: author.clientName });
      const changed = change(read.value, newStamp);
      if (changed._tag === "Err") return refuse(changed.error);
      const { file, note } = changed.value;
      const text = file === read.value ? undefined : writeTasksFile(file);
      // Both are looked at before either is written.
      const size = text === undefined ? 0 : encodeUtf8(text).byteLength;
      if (size > limit) return refuse({ error: "too_large", size, limit });
      if (note !== undefined) {
        const { path } = note;
        const noteSize = encodeUtf8(note.text).byteLength;
        if (noteSize > limit) {
          return refuse({ error: "main_note_too_large", path, size: noteSize, limit });
        }
        const above = note.isNew ? this.placeFor(path) : done([]);
        if (above._tag === "Err") return refuse({ error: "path_taken", path });
        this.putText(path, note.text, above.value, note.isNew, author.actor);
      }
      if (text !== undefined) {
        this.putText(taskStorePath, text, place.value, row === undefined, author.actor);
      }
      const task =
        file.tasks.find((one) => one.id === id) ?? panic("A task changed is not in the file.");
      const summary = {
        ...summariesIn(file, this.mainNotes())(task),
        ...(note?.isNew === true ? { mainNoteCreated: true as const } : {}),
      };
      if (once !== undefined) {
        this.keepAnswer(once.credential, once.key, JSON.stringify(summary));
      }
      return { _tag: "Ok", value: summary };
    });
    if (!("inR2" in outcome)) return outcome;
    const hash = outcome.inR2;
    const text = await tasksTextInR2(this.env.ATTACHMENTS, hash, limit);
    if (text._tag === "Err") return refuse(text.error);
    return this.changeTasks(id, author, change, once, { hash, text: text.value });
  }

  createFolder(path: NotePath, actor = ""): Outcome<null> {
    return this.ctx.storage.transactionSync(() => {
      const place = this.placeFor(path);
      if (place._tag === "Err") return place;
      this.addFolders([...place.value, path], actor);
      return done(null);
    });
  }

  /** Deletes the file at `path`, if it is still at `expected`, into the trash. */
  deleteFile(path: NotePath, expected: ServerVersion, actor = ""): Outcome<null> {
    return this.ctx.storage.transactionSync(() => {
      const row = this.row(path);
      if (row?.kind !== "file" || row.hash === null) return refused("not_found");
      if (row.version !== expected) return refused("version_conflict", { current: row.version });
      this.purge();
      const { seq } = this.sql
        .exec<{ seq: number }>(
          "INSERT INTO trash (path, deleted_at, hash, text) VALUES (?, ?, ?, ?) RETURNING seq",
          path,
          Date.now(),
          row.hash,
          row.text,
        )
        .one();
      this.publishing.trashed(path, seq);
      this.sql.exec("DELETE FROM files WHERE path = ?", path);
      this.sql.exec("DELETE FROM links WHERE source = ?", path);
      this.log({ type: "delete", path }, actor, "file");
      return done(null);
    });
  }

  /**
   * Moves the file or folder at `from` to `to`, and with `links: "rewrite"`
   * rewrites the links the move changes, in notes, canvases and the
   * descriptions of tasks, and the files canvases show, and has
   * the tasks and the settings follow (`filesFollowing`), all in
   * one transaction. Also says which of the two it moved. What R2 has to do
   * for it, giving files to read and taking those not kept here, is
   * done between two tries, each looking at the vault as it is by then.
   * `by` is the client's name, for the tasks' changes, when an agent moves it.
   */
  async move(
    from: NotePath,
    to: NotePath,
    options: MoveOptions,
    device = "",
    by?: string,
  ): Promise<Outcome<MovedEntry>> {
    // The same for every try: R2 is asked to take what the one before made.
    const stamp: MoveStamp = {
      at: new Date(),
      newId: () => crypto.randomUUID(),
      ...(by === undefined ? {} : { by }),
    };
    const texts = new Map<ContentHash, string | undefined>();
    const limits = this.env.TEST_SIZE_LIMITS ?? SIZE_LIMITS;
    const large = new Map<ContentHash, CanvasToCheck["content"]>();
    const stored = new Set<ContentHash>();
    const refusedByR2 = new Set<ContentHash>();
    const hasRoom = roomForCanvases(limits);
    for (;;) {
      const inR2 = { large, texts, stored, refusedByR2 };
      const tried = this.tryMove(from, to, options, device, stamp, inR2);
      if (tried._tag !== "R2") return tried;
      for (const hash of tried.texts) texts.set(hash, await this.smallTextInR2(hash));
      await this.readCanvases(tried.unread, large, hasRoom);
      for (const { hash, content } of tried.unstored) {
        const put = await fromPromise(
          async () => {
            if (await claimAttachment(this.env, hash)) return;
            await this.env.ATTACHMENTS.put(hash, content, { sha256: hash });
          },
          () => undefined,
        );
        (put._tag === "Ok" ? stored : refusedByR2).add(hash);
      }
    }
  }

  /**
   * The text R2 holds under `hash`; undefined when R2 does not give it, it is
   * not UTF-8, or it is over a note's size.
   */
  private async smallTextInR2(hash: ContentHash): Promise<string | undefined> {
    const got = await fromPromise(
      async () => {
        const object = await this.env.ATTACHMENTS.get(hash);
        if (object === null) return undefined;
        if (object.size <= (this.env.TEST_SIZE_LIMITS ?? SIZE_LIMITS).note) {
          return new Uint8Array(await object.arrayBuffer());
        }
        await object.body.cancel();
        return undefined;
      },
      () => undefined,
    );
    if (got._tag === "Err" || got.value === undefined) return undefined;
    const text = decodeUtf8(got.value);
    return text._tag === "Ok" ? text.value : undefined;
  }

  /**
   * What becomes of each file of `following` that a move changes, its
   * content given when R2 is to hold it, and of the links in tasks'
   * descriptions (`Followed`); or, first, the hashes of those R2
   * is still to give (`texts` has the ones it gave).
   */
  private follow(
    following: readonly FollowingFile[],
    texts: ReadonlyMap<ContentHash, string | undefined>,
  ) {
    const unread: ContentHash[] = [];
    let descriptions: DescriptionsMoved | undefined;
    const made = following.flatMap(({ path, after }) => {
      const row = this.row(path);
      if (row === undefined || row.hash === null) return [];
      if (row.text === null && !texts.has(row.hash)) {
        unread.push(row.hash);
        return [];
      }
      const { text, descriptions: moved } = after(row.text ?? texts.get(row.hash));
      descriptions ??= moved;
      if (text === undefined) return [];
      const content = encodeUtf8(text);
      const inVault = isKeptAsText(path, content, this.env.TEST_SIZE_LIMITS ?? SIZE_LIMITS);
      return [
        {
          path,
          hash: sha256HexNow(content),
          text: inVault ? text : null,
          content: inVault ? undefined : content,
        },
      ];
    });
    return { unread, made, descriptions };
  }

  /** `move`, unless R2 has something to do before: then nothing is changed. */
  private tryMove(
    from: NotePath,
    to: NotePath,
    options: MoveOptions,
    device: string,
    stamp: MoveStamp,
    inR2: {
      /** The canvases read from R2, by hash (`readCanvases`). */
      readonly large: ReadonlyMap<ContentHash, CanvasToCheck["content"]>;
      /** The files that follow the move read from R2, by hash; undefined for one it did not give. */
      readonly texts: ReadonlyMap<ContentHash, string | undefined>;
      /** What the move makes that is not kept here and R2 has by now. */
      readonly stored: ReadonlySet<ContentHash>;
      /** What R2 did not take: the file stays as it is, and a canvas is told of as not rewritten. */
      readonly refusedByR2: ReadonlySet<ContentHash>;
    },
  ): Outcome<MovedEntry> | NeedsR2 {
    return this.ctx.storage.transactionSync(() => {
      const row = this.row(from);
      if (row === undefined) return refused("not_found", { path: from });
      if (options.expected !== undefined) {
        if (row.kind !== "file") return refused("not_found", { path: from });
        if (row.version !== options.expected) {
          return refused("version_conflict", { current: row.version, path: from });
        }
      }
      const place = this.placeFor(to);
      if (place._tag === "Err") return refused(place.error.error, { path: to });
      const isRewriting = options.links === "rewrite";
      const limits = this.env.TEST_SIZE_LIMITS ?? SIZE_LIMITS;
      const isFolder = row.kind !== "file";
      const plan = planServerMove(this.filePaths(), from, to);
      const following = this.follow(
        isRewriting ? filesFollowing({ from, to, isFolder, plan }, stamp, limits) : [],
        inR2.texts,
      );
      const unread = isRewriting ? this.canvasesInR2(inR2.large) : [];
      if (unread.length > 0 || following.unread.length > 0) {
        return { _tag: "R2", unread, texts: following.unread, unstored: [] };
      }
      const notes = isRewriting ? rewriteLinks(plan, this.notesToCheck(plan)) : [];
      const canvases = rewriteCanvases(plan, isRewriting ? this.canvases(inR2.large) : []);
      const limit = limits.note;
      const made = [...notes, ...canvases.rewrites].map((rewrite) => {
        const content = encodeUtf8(rewrite.text);
        const inVault = isNote(rewrite.path) || content.byteLength <= limit;
        const path = plan.moves.get(rewrite.path) ?? rewrite.path;
        const text = inVault ? rewrite.text : null;
        return { path, hash: sha256HexNow(content), text, content: inVault ? undefined : content };
      });
      const isRefused = ({ hash, content }: Pick<(typeof made)[number], "hash" | "content">) =>
        content !== undefined && inR2.refusedByR2.has(hash);
      const rewrites = made.filter((rewrite) => !isRefused(rewrite));
      const followed = following.made.filter((file) => !isRefused(file));
      const unstored = [...rewrites, ...followed].flatMap(({ hash, content }) =>
        content === undefined || inR2.stored.has(hash) ? [] : [{ hash, content }],
      );
      if (unstored.length > 0) return { _tag: "R2", unread: [], texts: [], unstored };
      this.addFolders(place.value, device);
      // As in `storeFile`, for all the paths it may go to.
      this.sql.exec(`DELETE FROM history WHERE ${LEFT_BEHIND}`, this.since());
      this.moveRows(from, to);
      // Renamed to a note, or from one: only a note's links are in the index.
      if (row.kind === "file" && isNote(from) !== isNote(to)) {
        indexLinks(this.sql, to, isNote(to) ? (row.text ?? "") : "");
      }
      this.log({ type: row.kind === "file" ? "moveFile" : "moveFolder", from, to }, device);
      const rewritten = rewrites.map(({ path, hash, text }): RewrittenNote => {
        const kept = this.row(path)?.modified_at ?? undefined;
        const written = this.storeFile(path, hash, text, device, false, kept);
        this.log({ type: "write", path, ...written, reason: "renameLinks" }, device);
        return { path, version: written.version, hash };
      });
      // After the rewrites, which a client takes to come right after the move (`createRelinkLog`).
      for (const { path, hash, text } of followed) {
        const written = this.storeFile(path, hash, text, device);
        this.log({ type: "write", path, ...written, reason: "edit" }, device);
      }
      const notRewritten = [
        ...canvases.notRewritten,
        ...made.filter(isRefused).map(({ path }) => path),
      ];
      const isTasksRefused = following.made.some(
        (file) => file.path === taskStorePath && isRefused(file),
      );
      const descriptions = isTasksRefused
        ? descriptionsNotWritten(following.descriptions)
        : following.descriptions;
      return done({
        rewritten,
        ...(notRewritten.length === 0 ? {} : { notRewritten }),
        ...(descriptions === undefined ? {} : { descriptions }),
        kind: row.kind === "file" ? "file" : "folder",
      });
    });
  }

  deleteFolder(path: NotePath, actor = ""): Outcome<null> {
    return this.ctx.storage.transactionSync(() => {
      const row = this.row(path);
      if (row?.kind !== "directory") return refused("not_found");
      // Everything inside sorts between "<path>/" and "<path>0" ('0' follows '/').
      const inside = this.sql
        .exec("SELECT 1 FROM files WHERE path > ? AND path < ? LIMIT 1", `${path}/`, `${path}0`)
        .toArray();
      if (inside.length > 0) return refused("folder_not_empty");
      this.sql.exec("DELETE FROM files WHERE path = ?", path);
      this.log({ type: "delete", path }, actor, "folder");
      return done(null);
    });
  }

  /**
   * Logs `reports` (回報) sent by `actor`, as `ServerVault.report` tells:
   * once each by ID, at their time or now when that is later, none older
   * than the activity log keeps.
   */
  report(reports: readonly Report[], actor: string): void {
    const now = Date.now();
    const since = changesKeptSince(now);
    for (const { id, at, event } of reports) {
      if (at < since) continue;
      this.sql.exec(
        `INSERT INTO reports (id, actor, at, event, problem) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (id) DO NOTHING`,
        id,
        actor,
        Math.min(at, now),
        JSON.stringify(event),
        isProblem(event) ? 1 : 0,
      );
    }
  }

  /**
   * A page of the activity log (活動紀錄), newest first: up to `limit` of
   * the changes logged, with who made them and when, and the reports sent,
   * before the entry `before` (from the newest when undefined), and whether
   * older ones remain. Changes logged before the vault kept who and when are
   * left out. With `problems`, only the problems (`isProblem`); either way,
   * how many problems the whole log holds.
   */
  activity(
    before: string | undefined,
    limit: number,
    problems = false,
  ): { entries: LoggedActivity[]; more: boolean; problems: number } {
    this.forgetOldChanges();
    // The newest change outlives the 90 days (see `forgetOldChanges`), but not here.
    const keptFrom = changesKeptSince(Date.now());
    const counted =
      this.sql
        .exec<{ count: number }>(
          `SELECT COUNT(*) AS count FROM changes WHERE ${LOGGED_ACTIVITY} AND at >= ? AND ${A_PROBLEM}`,
          keptFrom,
        )
        .one().count +
      this.sql
        .exec<{ count: number }>("SELECT COUNT(*) AS count FROM reports WHERE problem = 1")
        .one().count;
    const place =
      before === undefined
        ? { at: Number.MAX_SAFE_INTEGER, log: "report" as const, seq: Number.MAX_SAFE_INTEGER }
        : activityPlace(before);
    if (place === undefined) return { entries: [], more: false, problems: counted };
    // Changes are logged in time order, so before a change is before its
    // place in the log; before a report, at or before its time.
    const [changesBefore, changeBound] =
      place.log === "change" ? ["seq < ?", place.seq] : ["at <= ?", place.at];
    // The cursors read rows as they are asked for, so merging stops reading
    // once it has the page.
    const changeRows = this.sql.exec<{ seq: number; event: string; actor: string; at: number }>(
      `SELECT seq, event, actor, at FROM changes
       WHERE ${changesBefore} AND ${LOGGED_ACTIVITY} AND at >= ? ${problems ? `AND ${A_PROBLEM}` : ""}
       ORDER BY seq DESC`,
      changeBound,
      keptFrom,
    );
    const reportRows = this.sql.exec<{ seq: number; event: string; actor: string; at: number }>(
      `SELECT seq, event, actor, at FROM reports
       WHERE (at < ? OR (at = ? AND seq < ?)) ${problems ? "AND problem = 1" : ""}
       ORDER BY at DESC, seq DESC`,
      place.at,
      place.at,
      // At the same time, a report reads before a change, and after a later report.
      place.log === "report" ? place.seq : 0,
    );
    // What is logged at or after `before`, which may hold saves an entry read before has.
    const newerRows =
      before === undefined || problems
        ? []
        : this.sql.exec<{ seq: number; event: string; actor: string; at: number }>(
            `SELECT seq, event, actor, at FROM changes
             WHERE ${place.log === "change" ? "seq >= ?" : "at > ?"} AND at < ?
               AND ${LOGGED_ACTIVITY} AND at >= ?
             ORDER BY seq DESC`,
            place.log === "change" ? place.seq : place.at,
            place.at + HISTORY_STEP_MS,
            keptFrom,
          );
    const loggedChanges = function* (
      rows: Iterable<{ seq: number; event: string; actor: string; at: number }>,
    ): Generator<LoggedChange<string>> {
      for (const row of rows) {
        const stored: unknown = JSON.parse(row.event);
        const event = parseChangeEvent(stored) ?? panic(`The logged change ${row.seq} is broken.`);
        yield {
          id: activityId({ at: row.at, log: "change", seq: row.seq }),
          at: row.at,
          actor: row.actor,
          event: activityEventOf(event, deletedKindOf(stored)),
        };
      }
    };
    const reports = function* (): Generator<LoggedChange<string>> {
      for (const row of reportRows) {
        const id = activityId({ at: row.at, log: "report", seq: row.seq });
        const event: unknown = JSON.parse(row.event);
        const report =
          parseReport({ id, at: row.at, event }) ??
          panic(`The logged report ${row.seq} is broken.`);
        yield { id, at: row.at, actor: row.actor, event: report.event };
      }
    };
    return {
      ...mergedActivity(
        newestFirst(loggedChanges(changeRows), reports()),
        limit,
        (one, other) => one === other,
        loggedChanges(newerRows),
      ),
      problems: counted,
    };
  }
}
