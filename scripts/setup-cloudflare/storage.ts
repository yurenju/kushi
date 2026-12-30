// Writes the kushi repo's own KV namespace and R2 bucket into wrangler.jsonc,
// for the CI setup wizard (scripts/setup-cloudflare.sh, see docs/deploy.md).
// A line edit rather than a JSON rewrite, so the file's comments survive.
import { parseJsonc } from "../jsonc.ts";
import { isRecord } from "../../packages/core/src/lib/record/index.ts";

export type StorageIds = {
  /** OAUTH_KV namespace id. */
  readonly kvId: string;
  /** ATTACHMENTS bucket name. */
  readonly bucket: string;
};

export type StorageResult =
  | { readonly ok: true; readonly source: string }
  | { readonly ok: false; readonly problem: string };

const KV_KEY = '  "kv_namespaces":';
const R2_KEY = '  "r2_buckets":';

const sameJson = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * wrangler.jsonc with OAUTH_KV and ATTACHMENTS bound to the given resources.
 * Replaces earlier ids; refuses a layout it does not recognise rather than guess.
 */
export const withStorage = (source: string, ids: StorageIds): StorageResult => {
  const lines = source.split("\n");
  const kv = lines.findIndex((line) => line.startsWith(KV_KEY));
  const r2 = lines.findIndex((line) => line.startsWith(R2_KEY));
  if (kv === -1 || r2 === -1) {
    return { ok: false, problem: "wrangler.jsonc 頂層找不到 kv_namespaces 或 r2_buckets" };
  }
  const result = lines
    .with(kv, `${KV_KEY} [{ "binding": "OAUTH_KV", "id": ${JSON.stringify(ids.kvId)} }],`)
    .with(
      r2,
      `${R2_KEY} [{ "binding": "ATTACHMENTS", "bucket_name": ${JSON.stringify(ids.bucket)} }],`,
    )
    .join("\n");

  // Only one-line bindings can be edited this way: check the result says what we meant.
  const config = parseJsonc(result);
  if (
    !isRecord(config) ||
    !sameJson(config["kv_namespaces"], [{ binding: "OAUTH_KV", id: ids.kvId }]) ||
    !sameJson(config["r2_buckets"], [{ binding: "ATTACHMENTS", bucket_name: ids.bucket }])
  ) {
    return {
      ok: false,
      problem: "wrangler.jsonc 的 kv_namespaces 或 r2_buckets 不是單行寫法，請手動修改",
    };
  }
  return { ok: true, source: result };
};
