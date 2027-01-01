import { field } from "../field.ts";

/**
 * The server's daily cleanup (清理): the vaults deleted 30 days ago were
 * deleted for good, each of the others forgot what it keeps no longer, and the
 * attachments no vault had used for 30 days were deleted from R2. What R2 had
 * is there once it got through all of it.
 */
export const cleanup = {
  /**
   * `done`: it got through everything. `unfinished`: there was too much for
   * one go, and the next goes on from there. `stopped`: see `reason`.
   */
  outcome: field.oneOf(["done", "unfinished", "stopped"]),
  /**
   * Why it stopped. With nothing deleted but those vaults: the accounts told of no vault, a
   * vault (the event's `vault`) did not tell what it uses, R2 did not list what
   * it has, or so much of all there is was due that something else must be
   * wrong. On the way: a vault did not forget what it keeps no longer (there is
   * `versions` then), or R2 did not delete, and `deleted` is how far it got.
   */
  reason: field.optional(
    field.oneOf(["noVaultList", "vaultFailed", "bucketFailed", "tooMany", "deleteFailed"]),
  ),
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
  /** How many of those no vault has used for 30 days, and their size: what is to be deleted. */
  due: field.optional(field.number),
  dueBytes: field.optional(field.number),
  /** How many of those were deleted, and their size. */
  deleted: field.optional(field.number),
  deletedBytes: field.optional(field.number),
  /** How many history versions (歷史版本) were deleted, of files that left the trash. */
  versions: field.optional(field.number),
  durationMs: field.number,
  /** Asking the vaults, going through R2, then deleting from both. */
  steps: field.optional(field.steps(["vaults", "bucket", "delete"])),
};
