// The attachments (附件) this device has shown from a vault on a Kushi server,
// so they show offline too: part of the local cache (本機快取). Each is kept by
// the hash of its content, so files with the same content share one, and a
// file with new content is not taken for the old. Those not used for longest
// go once there are too many bytes. Never the only copy: the server has them.
import { fromPromise, match } from "@kushi/core/lib/result/index.ts";
import { isRecord } from "@kushi/core/lib/record/index.ts";
import type { ContentHash } from "@kushi/core/sync/protocol.ts";
import { type InDatabase, inDatabase, settled } from "./indexed-db.ts";

/**
 * Storage the browser refuses reads as nothing kept and keeps nothing: an
 * attachment is then only there while the server can be reached.
 */
export type AttachmentCache = {
  readonly read: (hash: ContentHash) => Promise<Uint8Array<ArrayBuffer> | undefined>;
  /** Keeps `content`, just used, making room for it; one too large to keep is not. */
  readonly write: (hash: ContentHash, content: Uint8Array<ArrayBuffer>) => Promise<void>;
};

/** How many bytes of attachments a device keeps, of all vaults together. */
const MOST_BYTES = 500_000_000;

/** The part of what the browser lets Kushi store that attachments may take: notes need room too. */
const PART_OF_QUOTA = 0.2;

/** The browser does not say how much may be stored. */
class QuotaUnknown {
  readonly _tag = "QuotaUnknown";
  constructor(readonly cause: unknown) {}
}

const limitHere = async (): Promise<number> =>
  match(
    await fromPromise(
      () => navigator.storage.estimate(),
      (cause) => new QuotaUnknown(cause),
    ),
    {
      Ok: ({ value }) => Math.min(MOST_BYTES, (value.quota ?? Infinity) * PART_OF_QUOTA),
      Err: () => MOST_BYTES,
    },
  );

/** The contents, by hash. */
const CONTENTS = "contents";
/** The size of each content and when it was last used, apart from it so that they are read without it. */
const USES = "uses";
const BY_TIME = "byTime";

type Use = { readonly hash: ContentHash; readonly size: number; readonly usedAt: number };

const parseUse = (value: unknown): Use | undefined => {
  if (!isRecord(value)) return undefined;
  const { hash, size, usedAt } = value;
  return typeof hash === "string" && typeof size === "number" && typeof usedAt === "number"
    ? { hash, size, usedAt }
    : undefined;
};

const attachmentsIn = (database: string): InDatabase =>
  inDatabase(database, 1, (db) => {
    db.createObjectStore(CONTENTS);
    db.createObjectStore(USES, { keyPath: "hash" }).createIndex(BY_TIME, "usedAt");
  });

/** The IndexedDB database of the attachments, beside `cache`, that of the notes. */
export const attachmentDatabaseOf = (cache: string): string => `${cache}-attachments`;

/** Deletes every attachment kept in `database`, for signing out (登出); whether the browser did. */
export const clearAttachments = (database: string): Promise<boolean> =>
  attachmentsIn(database)(
    [CONTENTS, USES],
    "readwrite",
    async (transaction) => {
      transaction.objectStore(CONTENTS).clear();
      transaction.objectStore(USES).clear();
      return true;
    },
    false,
  );

export type AttachmentCacheOptions = {
  /** While it says no, nothing is given or kept: what is still under way as the person signs out must not fill it again. */
  readonly keeps?: () => boolean;
  /** How many bytes to keep at most; by what the browser lets Kushi store by default. */
  readonly limit?: () => Promise<number>;
  /** The time now, in milliseconds. */
  readonly now?: () => number;
};

/** The attachments kept in the IndexedDB database `database`, of every vault this browser opened on a server. */
export const indexedDbAttachmentCache = (
  database: string,
  { keeps = () => true, limit = limitHere, now = Date.now }: AttachmentCacheOptions = {},
): AttachmentCache => {
  const inAttachments = attachmentsIn(database);
  const run: InDatabase = async (stores, mode, use, fallback) =>
    keeps() ? inAttachments(stores, mode, use, fallback) : fallback;

  /** Notes that the content `hash` is used now; whether it is kept at all. */
  const touch = (hash: ContentHash): Promise<boolean> => {
    const usedAt = now();
    return run(
      [USES],
      "readwrite",
      async (transaction) => {
        const uses = transaction.objectStore(USES);
        const use = parseUse(await settled<unknown>(uses.get(hash)));
        if (use === undefined) return false;
        uses.put({ ...use, usedAt });
        return true;
      },
      false,
    );
  };

  return {
    read: async (hash) => {
      const content = await run<unknown>(
        [CONTENTS],
        "readonly",
        (transaction) => settled(transaction.objectStore(CONTENTS).get(hash)),
        undefined,
      );
      if (!(content instanceof ArrayBuffer)) return undefined;
      // On its own, so a full disk that refuses it does not take the content away.
      await touch(hash);
      return new Uint8Array(content);
    },
    write: async (hash, content) => {
      if (await touch(hash)) return;
      const most = await limit();
      const size = content.byteLength;
      if (size > most) return;
      const usedAt = now();
      await run(
        [CONTENTS, USES],
        "readwrite",
        async (transaction) => {
          const contents = transaction.objectStore(CONTENTS);
          const uses = transaction.objectStore(USES);
          const oldestFirst = (await settled<unknown[]>(uses.index(BY_TIME).getAll())).flatMap(
            (value) => parseUse(value) ?? [],
          );
          // Another tab may have kept it meanwhile: it is put again, not counted twice.
          const others = oldestFirst.filter((use) => use.hash !== hash);
          let total = others.reduce((sum, use) => sum + use.size, size);
          for (const use of others) {
            if (total <= most) break;
            contents.delete(use.hash);
            uses.delete(use.hash);
            total -= use.size;
          }
          const whole = size === content.buffer.byteLength ? content : content.slice();
          contents.put(whole.buffer, hash);
          uses.put({ hash, size, usedAt } satisfies Use);
        },
        undefined,
      );
    },
  };
};
