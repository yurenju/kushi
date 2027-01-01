// The daily cleanup (清理): finds the attachments in R2 that no vault uses,
// and remembers since when. R2 is shared by every vault, by content, so no
// vault can tell this alone: each is asked what it uses, and what R2 has is
// held against that, all of it again each day, so a mistake is not kept. Of
// the attachments it deletes none yet, and tells in the Diagnostic Log
// (診斷紀錄) what it found. First it deletes for good the vaults deleted 30
// days ago (ADR 0030); their attachments are then as any no vault uses.
import { DurableObject } from "cloudflare:workers";
import { fromPromise } from "@kushi/core/lib/result/index.ts";
import { diagnosticId } from "@kushi/core/sync/diagnostics/index.ts";
import { keptSince } from "@kushi/core/sync/history.ts";
import type { ContentHash } from "@kushi/core/sync/protocol.ts";
import { thumbnailOf } from "../api/thumbnails.ts";
import { accounts } from "../auth/session.ts";
import { serverRecorder } from "../diagnostics/log.ts";
import type { Env } from "../env.ts";
import { migrate, type Migration } from "../vault/migrations.ts";

/**
 * How far one go reaches: so many lists of R2, of so many objects each. A
 * vault tells of `hashes` attachments at a time.
 */
type Reach = { readonly pages: number; readonly objects: number; readonly hashes: number };
/** A list of R2 has 1,000 objects at most, and an invocation may only ask for so many. */
const REACH: Reach = { pages: 200, objects: 1000, hashes: 10_000 };
/** How long after a go that did not get through everything the next one starts. */
const NEXT_GO_MS = 60_000;

/** The cleanup's schema; append only, as a vault's (`VAULT_MIGRATIONS`). */
const CLEANUP_MIGRATIONS: readonly Migration[] = [
  (sql) => {
    // The attachments no vault uses, since when that was first seen, and
    // their size with their thumbnails'.
    sql.exec(`
      CREATE TABLE unused (
        hash TEXT PRIMARY KEY,
        size INTEGER NOT NULL,
        since INTEGER NOT NULL
      ) WITHOUT ROWID
    `);
    // The way through R2 under way, if any: one row with the last key seen and
    // what was counted up to it, and what was found unused, which goes into
    // `unused` only at the end.
    sql.exec(
      "CREATE TABLE way (after TEXT NOT NULL, attachments INTEGER NOT NULL, bytes INTEGER NOT NULL)",
    );
    sql.exec("CREATE TABLE found (hash TEXT PRIMARY KEY, size INTEGER NOT NULL) WITHOUT ROWID");
  },
];

type Way = { after: string; attachments: number; bytes: number };

/** What the vaults use together, or which of them did not tell; no `vault` when there is none to ask. */
type InUse =
  | {
      readonly _tag: "Told";
      readonly hashes: ReadonlySet<ContentHash>;
      readonly leftBehind: number;
      readonly vaults: number;
    }
  | { readonly _tag: "Untold"; readonly vault?: string; readonly vaults: number };

/** The hash of the attachment the object at `key` in R2 is, or is the thumbnail of. */
const attachmentOf = (key: string): ContentHash | undefined =>
  /^[0-9a-f]{64}$/.test(key) ? key : thumbnailOf(key);

/** The server's one cleanup. */
export class CleanupObject extends DurableObject {
  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env);
    void ctx.blockConcurrencyWhile(async () => migrate(ctx.storage, CLEANUP_MIGRATIONS));
  }

  private get sql(): SqlStorage {
    return this.ctx.storage.sql;
  }

  private going: Promise<void> | undefined;

  /**
   * One go of the cleanup, or the one under way. When R2 has more than one go
   * reaches, the next one goes on from there in a minute.
   */
  run(reach: Reach = REACH): Promise<void> {
    this.going ??= this.go(reach).finally(() => {
      this.going = undefined;
    });
    return this.going;
  }

  override alarm(): Promise<void> {
    return this.run();
  }

  private async go({ pages, objects: limit, hashes }: Reach): Promise<void> {
    const operation = serverRecorder(this.env, this.ctx).start("Cleanup");
    operation.step("vaults");
    const purged = await this.purgeVaults();
    // Each go asks again: what was not used in the one before may be by now.
    const inUse = await this.inUse(hashes);
    const { vaults } = inUse;
    if (inUse._tag === "Untold") {
      this.startOver();
      const reason = inUse.vault === undefined ? "noVaultList" : "vaultFailed";
      operation.end({
        outcome: "stopped",
        reason,
        vaults,
        purged,
        vault: diagnosticId(inUse.vault),
      });
      return;
    }
    operation.step("bucket");
    for (let page = 0; page < pages; page += 1) {
      const { after } = this.way();
      const listed = await fromPromise(
        () => this.env.ATTACHMENTS.list({ limit, ...(after === "" ? {} : { startAfter: after }) }),
        () => undefined,
      );
      if (listed._tag === "Err") {
        this.startOver();
        operation.end({ outcome: "stopped", reason: "bucketFailed", vaults, purged });
        return;
      }
      this.pass(listed.value.objects, inUse.hashes);
      if (!listed.value.truncated) {
        const counts = this.conclude(inUse.hashes);
        operation.end({ outcome: "found", vaults, purged, ...counts, versions: inUse.leftBehind });
        return;
      }
    }
    await this.ctx.storage.setAlarm(Date.now() + NEXT_GO_MS);
    operation.end({ outcome: "unfinished", vaults, purged });
  }

  /**
   * Deletes for good what the vaults deleted 30 days ago hold, and has the
   * accounts remember that; gives how many. One that fails is tried again the next day.
   */
  private async purgeVaults(): Promise<number> {
    const store = accounts(this.env);
    const listed = await fromPromise(
      () => store.everyVault(),
      () => undefined,
    );
    if (listed._tag === "Err") return 0;
    const before = keptSince(Date.now());
    let purged = 0;
    for (const { id, deletedAt } of listed.value ?? []) {
      if (deletedAt === null || deletedAt > before) continue;
      const done = await fromPromise(
        async () => {
          await this.env.VAULT.get(this.env.VAULT.idFromName(id)).destroy();
          await store.vaultPurged(id);
        },
        () => undefined,
      );
      if (done._tag === "Ok") purged += 1;
    }
    return purged;
  }

  /**
   * Asks every vault, the recently deleted ones too, which attachments it uses, `limit` at a time; one that
   * does not tell ends it. So does a server that never had a vault: more likely
   * its accounts are lost, and then everything would look unused.
   */
  private async inUse(limit: number): Promise<InUse> {
    const listed = await fromPromise(
      () => accounts(this.env).everyVault(),
      () => undefined,
    );
    if (listed._tag === "Err" || listed.value === undefined) return { _tag: "Untold", vaults: 0 };
    const hashes = new Set<ContentHash>();
    let leftBehind = 0;
    for (const [told, { id, deletedAt }] of listed.value.entries()) {
      const vault = this.env.VAULT.get(this.env.VAULT.idFromName(id));
      let after: string | undefined = "";
      while (after !== undefined) {
        const from: string = after;
        const page = await fromPromise(
          () => vault.attachmentsInUse(from, limit, deletedAt ?? undefined),
          () => undefined,
        );
        if (page._tag === "Err") return { _tag: "Untold", vault: id, vaults: told };
        for (const hash of page.value.hashes) hashes.add(hash);
        after = page.value.more ? page.value.hashes.at(-1) : undefined;
        leftBehind += page.value.leftBehind;
      }
    }
    return { _tag: "Told", hashes, leftBehind, vaults: listed.value.length };
  }

  /** Forgets the way under way: the next go starts from the first object again. */
  private startOver(): void {
    this.sql.exec("DELETE FROM found");
    this.sql.exec("DELETE FROM way");
  }

  private way(): Way {
    return (
      this.sql.exec<Way>("SELECT * FROM way").toArray()[0] ?? {
        after: "",
        attachments: 0,
        bytes: 0,
      }
    );
  }

  /** Goes past `objects`, the next R2 has, and keeps which of them are not in use. */
  private pass(objects: readonly R2Object[], inUse: ReadonlySet<ContentHash>): void {
    this.ctx.storage.transactionSync(() => {
      let { after, attachments, bytes } = this.way();
      for (const { key, size } of objects) {
        after = key;
        bytes += size;
        const hash = attachmentOf(key);
        if (hash === key) attachments += 1;
        if (hash === undefined || inUse.has(hash)) continue;
        this.sql.exec(
          "INSERT INTO found (hash, size) VALUES (?, ?) ON CONFLICT (hash) DO UPDATE SET size = size + excluded.size",
          hash,
          size,
        );
      }
      this.sql.exec("DELETE FROM way");
      this.sql.exec(
        "INSERT INTO way (after, attachments, bytes) VALUES (?, ?, ?)",
        after,
        attachments,
        bytes,
      );
    });
  }

  /**
   * At the end of R2: remembers what was found as unused, from now on or from
   * when it already was, and forgets the rest, used again or gone from R2.
   */
  private conclude(inUse: ReadonlySet<ContentHash>) {
    return this.ctx.storage.transactionSync(() => {
      // What an earlier go found may be used since.
      for (const { hash } of this.sql.exec<{ hash: string }>("SELECT hash FROM found").toArray()) {
        if (inUse.has(hash)) this.sql.exec("DELETE FROM found WHERE hash = ?", hash);
      }
      const now = Date.now();
      this.sql.exec("DELETE FROM unused WHERE hash NOT IN (SELECT hash FROM found)");
      this.sql.exec(
        `INSERT INTO unused (hash, size, since) SELECT hash, size, ? FROM found WHERE true
         ON CONFLICT (hash) DO UPDATE SET size = excluded.size`,
        now,
      );
      const { attachments, bytes } = this.way();
      this.startOver();
      const counted = (where: string, ...values: readonly number[]) =>
        this.sql
          .exec<{ count: number; size: number }>(
            `SELECT COUNT(*) AS count, COALESCE(SUM(size), 0) AS size FROM unused ${where}`,
            ...values,
          )
          .one();
      const unused = counted("");
      const due = counted("WHERE since <= ?", keptSince(now));
      return {
        ...{ attachments, bytes },
        ...{ unused: unused.count, unusedBytes: unused.size },
        ...{ due: due.count, dueBytes: due.size },
      };
    });
  }
}

/** The server's cleanup, as the Worker calls it. */
export const cleanupObject = (env: Env): DurableObjectStub<CleanupObject> =>
  env.CLEANUP.get(env.CLEANUP.idFromName("cleanup"));
