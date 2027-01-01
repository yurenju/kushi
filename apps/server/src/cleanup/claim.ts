// What everyone who puts an attachment into R2 does first, so that the daily
// cleanup (清理) does not delete it under them.
import type { ContentHash } from "@kushi/core/sync/protocol.ts";
import type { Env } from "../env.ts";

/** The server's one cleanup. */
export const cleanupObject = (env: Env) => env.CLEANUP.get(env.CLEANUP.idFromName("cleanup"));

/**
 * Tells the cleanup that a vault is about to use the attachment `hash`. Only
 * after this is what R2 says of it to be relied on: when it is there then, it
 * stays for 30 days at least, long after the vault has recorded it.
 */
export const claimAttachment = (env: Env, hash: ContentHash): Promise<void> =>
  cleanupObject(env).claim(hash);
