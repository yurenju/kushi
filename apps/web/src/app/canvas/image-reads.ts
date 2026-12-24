/** Reading the images a canvas (白板) shows: a few at once, and each once for all that show it. */
import {
  type NotePath,
  type ReadBytesError,
  type Vault,
  VaultAccessFailed,
} from "@kushi/core/core/vault/index.ts";
import { type AsyncResult, err, ok, type Result } from "@kushi/core/lib/result/index.ts";
import type { ListedVersions } from "../vault/reads-by-version.ts";

type Bytes = Result<Uint8Array<ArrayBuffer>, ReadBytesError>;

export type ImageReads = {
  /**
   * The bytes of the image at `path`. One whose turn comes when nobody who
   * asked `wants` it anymore is not read, and fails.
   */
  readonly read: (
    path: NotePath,
    wants: () => boolean,
  ) => AsyncResult<Uint8Array<ArrayBuffer>, ReadBytesError>;
};

const READS_AT_ONCE = 4;

/** How much of what was read is kept, in bytes, for moving back to it. */
const KEPT_BYTES = 64 * 1024 * 1024;

type Asked = {
  readonly bytes: Promise<Bytes>;
  readonly start: () => Promise<void>;
  readonly askers: (() => boolean)[];
};

export const createImageReads = (vault: Vault, listed: () => ListedVersions): ImageReads => {
  /** By path and version, those used last at the end. */
  const kept = new Map<string, Uint8Array<ArrayBuffer>>();
  let keptBytes = 0;
  const asked = new Map<string, Asked>();
  const waiting: Asked[] = [];
  let reading = 0;

  const keep = (key: string, bytes: Uint8Array<ArrayBuffer>) => {
    kept.set(key, bytes);
    keptBytes += bytes.byteLength;
    for (const [oldest, { byteLength }] of kept) {
      if (keptBytes <= KEPT_BYTES) return;
      kept.delete(oldest);
      keptBytes -= byteLength;
    }
  };

  const readNext = () => {
    while (reading < READS_AT_ONCE) {
      const next = waiting.shift();
      if (next === undefined) return;
      reading += 1;
      void next.start().finally(() => {
        reading -= 1;
        readNext();
      });
    }
  };

  const ask = (path: NotePath, key: string, version: string | undefined): Asked => {
    const { promise, resolve } = Promise.withResolvers<Bytes>();
    const askers: (() => boolean)[] = [];
    return {
      bytes: promise,
      askers,
      start: async () => {
        const read = askers.some((wants) => wants())
          ? await vault.readBytes(path)
          : err(new VaultAccessFailed("nothing shows it anymore"));
        asked.delete(key);
        if (read._tag === "Ok" && version !== undefined) keep(key, read.value);
        resolve(read);
      },
    };
  };

  return {
    read: async (path, wants) => {
      const version = listed().get(path);
      const key = `${version ?? ""} ${path}`;
      const bytes = kept.get(key);
      if (bytes !== undefined) {
        kept.delete(key);
        kept.set(key, bytes);
        return ok(bytes);
      }
      const now = asked.get(key) ?? ask(path, key, version);
      now.askers.push(wants);
      if (!asked.has(key)) {
        asked.set(key, now);
        waiting.push(now);
        readNext();
      }
      return now.bytes;
    },
  };
};
