// How long a grant lasts (ADR 0012): while it is in use, each refresh gives
// it another 30 days, but never past 180 days from when the user signed in.
// The OAuth provider has no such longest time, so it is told at each refresh
// how long the grant may go on.
import type { GrantSummary, OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import { accounts } from "../auth/session.ts";
import type { Env } from "../env.ts";

const DAY_S = 24 * 60 * 60;
/** How long a grant lasts without being refreshed, in seconds. */
export const GRANT_IDLE_S = 30 * DAY_S;
/** How long a grant lasts at most, in seconds since it began. */
const GRANT_LONGEST_S = 180 * DAY_S;
/** The shortest lifetime the provider takes, in seconds. */
const SHORTEST_S = 60;

/** When a grant that began at `startedAt` ends if it is used at `now` and never again; all in milliseconds. */
export const grantExpiry = (startedAt: number, now: number): number =>
  Math.min(now + GRANT_IDLE_S * 1000, startedAt + GRANT_LONGEST_S * 1000);

/** All the grants the provider has for the account. */
export const providerGrants = async (
  oauth: OAuthHelpers,
  accountId: string,
): Promise<GrantSummary[]> => {
  const grants: GrantSummary[] = [];
  let cursor: string | undefined;
  do {
    const page = await oauth.listUserGrants(accountId, cursor === undefined ? {} : { cursor });
    grants.push(...page.items);
    cursor = page.cursor;
  } while (cursor !== undefined);
  return grants;
};

/**
 * When the grant began. One from before the account kept that began when the
 * provider says it was given, or else now; the account keeps it from here on.
 */
const startOf = async (
  env: Env,
  oauth: OAuthHelpers,
  grant: { readonly id: string; readonly accountId: string },
): Promise<number> => {
  const store = accounts(env);
  const kept = await store.grantStartedAt(grant.id);
  if (kept !== null) return kept;
  const given = (await providerGrants(oauth, grant.accountId)).find(
    (each) => each.id === grant.id,
  )?.createdAt;
  const startedAt = Number.isFinite(given) ? Number(given) * 1000 : Date.now();
  await store.grantStarted(grant.id, startedAt);
  return startedAt;
};

/** How long the grant may go on without another refresh from now, in seconds. */
export const refreshedLifetime = async (
  env: Env,
  oauth: OAuthHelpers,
  grant: { readonly id: string; readonly accountId: string },
): Promise<number> => {
  const startedAt = await startOf(env, oauth, grant);
  const now = Date.now();
  // The provider refuses a grant this close to its end itself, so the shortest
  // only matters when the end comes between its check and this.
  return Math.max(SHORTEST_S, Math.floor((grantExpiry(startedAt, now) - now) / 1000));
};
