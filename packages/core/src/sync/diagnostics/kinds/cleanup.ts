import { field } from "../field.ts";

/**
 * The server's daily cleanup (清理) deleted for good the vaults deleted 30
 * days ago, and looked for what no vault uses any more: of that it only tells
 * what it found, and deletes nothing. What it found is there when
 * it is `found`; the vaults it asked and how long it took always are.
 */
export const cleanup = {
  /**
   * `found`: it got through everything. `unfinished`: there was too much for
   * one go, and the next goes on from there. `stopped`: see `reason`.
   */
  outcome: field.oneOf(["found", "unfinished", "stopped"]),
  /**
   * Why it stopped, having changed nothing it knew: the accounts told of no
   * vault, a vault (the event's `vault`) did not tell what it
   * uses, or R2 did not list what it has.
   */
  reason: field.optional(field.oneOf(["noVaultList", "vaultFailed", "bucketFailed"])),
  /** How many vaults told what they use. */
  vaults: field.number,
  /** How many vaults deleted 30 days ago it deleted for good. */
  purged: field.optional(field.number),
  /** How many attachments R2 has, and the size of all it has, thumbnails (縮圖) too, in bytes. */
  attachments: field.optional(field.number),
  bytes: field.optional(field.number),
  /** How many of them no vault uses, and their size with their thumbnails'. */
  unused: field.optional(field.number),
  unusedBytes: field.optional(field.number),
  /** How many of those no vault has used for 30 days, and their size. */
  due: field.optional(field.number),
  dueBytes: field.optional(field.number),
  /** How many history versions (歷史版本) are of files that have left the trash. */
  versions: field.optional(field.number),
  durationMs: field.number,
  /** Asking the vaults, then going through R2. */
  steps: field.optional(field.steps(["vaults", "bucket"])),
};
