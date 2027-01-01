// What everyone who puts an attachment into R2 does first, so that the daily
// cleanup (清理) does not delete it under them.
import type { ContentHash } from "@kushi/core/sync/protocol.ts";
import type { Env } from "../env.ts";

/** The server's one cleanup. */
export const cleanupObject = (env: Env) => env.CLEANUP.get(env.CLEANUP.idFromName("cleanup"));

/**
 * Tells the cleanup that a vault is about to use the attachment `hash`, and
 * gives whether R2 has it; if not, it is to be put there. Only after this can
 * R2 be relied on: what it has then stays for 30 days at least, long after the
 * vault has recorded it.
 */
export const claimAttachment = async (env: Env, hash: ContentHash): Promise<boolean> => {
  const mayStillGo = await cleanupObject(env).claim(hash);
  return !mayStillGo && (await env.ATTACHMENTS.head(hash)) !== null;
};
