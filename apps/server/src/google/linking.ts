// Linking an account to Google Calendar, and using the link: the refresh
// token stays between AccountObject and Google, and only what is here asks
// Google for anything.
import { isoBase64URL } from "@simplewebauthn/server/helpers";
import { type AsyncResult, err, match, ok } from "@kushi/core/lib/result/index.ts";
import { accounts } from "../auth/session.ts";
import type { Env } from "../env.ts";
import {
  type Access,
  authorizeUrl,
  type CalendarApiOff,
  exchangeCode,
  type GoogleClient,
  GoogleUnavailable,
  type ListedCalendar,
  type ReadError,
  readCalendars,
  refreshAccess,
  revokeAuthorization,
} from "./api.ts";
import type { GoogleLink } from "./store.ts";

/** Google no longer takes what was linked: the person has to link it again. */
export class LinkEnded {
  readonly _tag = "LinkEnded";
}

const random = (): string => isoBase64URL.fromBuffer(crypto.getRandomValues(new Uint8Array(32)));

const s256 = async (verifier: string): Promise<string> =>
  isoBase64URL.fromBuffer(
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))),
  );

/** Google has languages by region where Kushi has them by script. */
const googleLanguage = (language: string): string => (language === "zh-Hant" ? "zh-TW" : language);

/** The address to send the person to. `asked` is the language the app wants the pages in. */
export const beginLinking = async (
  env: Env,
  client: GoogleClient,
  origin: string,
  accountId: string,
  { language, asked }: { language: string; asked: string | undefined },
): Promise<string> => {
  const [state, verifier] = [random(), random()];
  await accounts(env).beginGoogleLink(state, accountId, { verifier, asked: asked ?? null });
  return authorizeUrl(client, origin, {
    state,
    challenge: await s256(verifier),
    language: googleLanguage(language),
  });
};

/**
 * How linking went, for the account page to say:
 *
 * - `expired`: the way back does not belong to a link begun by this account
 *   within the last minutes.
 * - `scopes`: the person did not allow both things asked for.
 * - `client`, `api`: the client at Google is not set up right.
 */
export type Linked = "linked" | "expired" | "cancelled" | "scopes" | "client" | "api" | "failed";

const link = async (
  env: Env,
  client: GoogleClient,
  origin: string,
  accountId: string,
  code: string,
  verifier: string,
): Promise<Linked> => {
  const granted = await exchangeCode(client, origin, code, verifier);
  if (granted._tag === "Err") return granted.error._tag === "ClientRefused" ? "client" : "failed";
  const { access, refreshToken, complete } = granted.value;
  if (refreshToken === undefined) return "failed";

  const store = accounts(env);
  const before = await store.googleLink(accountId);
  // Google revokes all that the person allowed this project, whatever token
  // it is told: giving this one back would end a link that works.
  const giveBack = async (): Promise<void> => {
    const current = await store.googleLink(accountId);
    if (current === undefined || current.ended || current.clientId !== client.id) {
      await revokeAuthorization(refreshToken);
    }
  };
  if (!complete) {
    await giveBack();
    return "scopes";
  }
  const read = await readCalendars(access);
  const own = read._tag === "Ok" ? read.value.find(({ primary }) => primary) : undefined;
  if (read._tag === "Err" || own === undefined) {
    await giveBack();
    return read._tag === "Err" && read.error._tag === "CalendarApiOff" ? "api" : "failed";
  }
  const saved = await store.saveGoogleLink(
    accountId,
    { googleAccount: own.id, refreshToken, clientId: client.id, access },
    read.value.filter(({ selected }) => selected).map(({ id }) => id),
    before?.refreshToken,
  );
  if (!saved) {
    // Unlinked, or linked in another tab, while Google was being asked.
    await giveBack();
    return "expired";
  }
  // The same person's older token stays, also one of another client: that
  // may be of the same project, and revoking it would end this link.
  if (before !== undefined && before.googleAccount !== own.id) {
    await revokeAuthorization(before.refreshToken);
  }
  return "linked";
};

/** The person is back from Google with `query`. */
export const finishLinking = async (
  env: Env,
  client: GoogleClient,
  origin: string,
  accountId: string,
  query: URLSearchParams,
): Promise<{ readonly linked: Linked; readonly asked: string | null }> => {
  const state = await accounts(env).takeGoogleState(query.get("state") ?? "", accountId);
  if (state === undefined) return { linked: "expired", asked: null };
  const { verifier, asked } = state;
  if (query.get("error") === "access_denied") return { linked: "cancelled", asked };
  const code = query.get("code") ?? "";
  const linked =
    code === "" ? "failed" : await link(env, client, origin, accountId, code, verifier);
  return { linked, asked };
};

/** Forgets the link; false when Google could not be told, and still has the authorization. */
export const unlink = async (env: Env, accountId: string): Promise<boolean> => {
  const before = await accounts(env).removeGoogleLink(accountId);
  // One that ended is gone at Google too, unless it was another client's.
  return before === undefined || (await revokeAuthorization(before.refreshToken));
};

const renewed = async (
  env: Env,
  client: GoogleClient,
  accountId: string,
  { refreshToken }: GoogleLink,
): AsyncResult<Access, LinkEnded | GoogleUnavailable> => {
  const access = await refreshAccess(client, refreshToken);
  if (access._tag === "Ok") {
    await accounts(env).googleAccessRenewed(accountId, refreshToken, access.value);
    return access;
  }
  return match(access.error, {
    GoogleRefused: async () => {
      await accounts(env).googleLinkEnded(accountId, refreshToken);
      return err(new LinkEnded());
    },
    // Not kept as ended: with the right secret in place it works again.
    ClientRefused: async () => err(new LinkEnded()),
    GoogleUnavailable: async (error) => err(error),
  });
};

/**
 * What `read` gives with the account's link: with a new access token when the
 * one kept is over, or turns out to be.
 */
export const withAccess = async <T>(
  env: Env,
  client: GoogleClient,
  accountId: string,
  current: GoogleLink,
  read: (access: Access) => AsyncResult<T, ReadError>,
): AsyncResult<T, LinkEnded | GoogleUnavailable | CalendarApiOff> => {
  // A refresh token works only with the client it was given to.
  if (current.ended || current.clientId !== client.id) return err(new LinkEnded());
  const { access } = current;
  const fresh = access !== null && access.expiresAt > Date.now();
  const first = fresh ? ok(access) : await renewed(env, client, accountId, current);
  if (first._tag === "Err") return first;
  let answer = await read(first.value);
  if (fresh && answer._tag === "Err" && answer.error._tag === "AccessEnded") {
    const second = await renewed(env, client, accountId, current);
    if (second._tag === "Err") return second;
    answer = await read(second.value);
  }
  if (answer._tag === "Ok") return answer;
  const { error } = answer;
  if (error._tag === "GoogleRefused") {
    await accounts(env).googleLinkEnded(accountId, current.refreshToken);
    return err(new LinkEnded());
  }
  // A token just made that does not work says nothing about the link.
  return err(error._tag === "AccessEnded" ? new GoogleUnavailable() : error);
};

/** How long the account page waits for the calendars. */
const PAGE_PATIENCE_MS = 4000;

/** What the account page shows of the link. */
export type LinkView =
  | {
      readonly _tag: "Unset";
      /** Linked before the server lost its client: it can still be let go of. */
      readonly googleAccount: string | undefined;
    }
  | { readonly _tag: "Unlinked" }
  | {
      readonly _tag: "Ended";
      readonly googleAccount: string;
      readonly lastReadAt: number | null;
    }
  | {
      readonly _tag: "Linked";
      readonly googleAccount: string;
      readonly linkedAt: number;
      /** Why there are none to show, when they could not be read. */
      readonly calendars:
        | readonly (ListedCalendar & { readonly shown: boolean })[]
        | "unavailable"
        | "api";
    };

export const linkView = async (
  env: Env,
  client: GoogleClient | undefined,
  accountId: string,
): Promise<LinkView> => {
  const current = await accounts(env).googleLink(accountId);
  if (client === undefined) return { _tag: "Unset", googleAccount: current?.googleAccount };
  if (current === undefined) return { _tag: "Unlinked" };
  const { googleAccount, linkedAt, lastReadAt } = current;
  const read = await Promise.race([
    withAccess(env, client, accountId, current, readCalendars),
    // The rest of the page, such as revoking a passkey, does not wait for Google.
    scheduler.wait(PAGE_PATIENCE_MS).then(() => err(new GoogleUnavailable())),
  ]);
  if (read._tag === "Ok") {
    const calendars = read.value.map((calendar) => ({
      ...calendar,
      shown: current.calendars.includes(calendar.id),
    }));
    return { _tag: "Linked", googleAccount, linkedAt, calendars };
  }
  return match(read.error, {
    LinkEnded: (): LinkView => ({ _tag: "Ended", googleAccount, lastReadAt }),
    GoogleUnavailable: (): LinkView => ({
      _tag: "Linked",
      googleAccount,
      linkedAt,
      calendars: "unavailable",
    }),
    CalendarApiOff: (): LinkView => ({ _tag: "Linked", googleAccount, linkedAt, calendars: "api" }),
  });
};
