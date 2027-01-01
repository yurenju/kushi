// The grants a user has given (one per client and device), beyond what the
// OAuth provider keeps: when each was last used, and refresh token reuse
// detection. The provider rotates refresh tokens and lets the previous one
// work until the new one is used (a client that lost an answer retries), but
// it does not notice an old token used again later: that is a copy in other
// hands, and the whole grant ends (spec #146, user story 19).
import type { GrantSummary, OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import type { Env } from "../env.ts";
import { type GrantEnd, logGrantEnded, logRefused } from "../diagnostics/request-log.ts";
import { type AsyncResult, err, fromPromise, ok } from "@kushi/core/lib/result/index.ts";
import { isRecord } from "@kushi/core/lib/record/index.ts";
import { browserOnSystem, deviceNameOf } from "@kushi/core/sync/device-name.ts";
import { accounts } from "../auth/session.ts";
import { providerGrants } from "./grant-lifetime.ts";
import { OAUTH_ROUTES, oauthHelpers, type OnRefused } from "./provider.ts";
import { sha256Hex } from "../sha256.ts";

/**
 * The grant a token belongs to. The provider writes every token as
 * `userId:grantId:secret`, and account IDs have no ':'.
 */
export const grantOf = (token: string): { id: string; accountId: string } | undefined => {
  const [accountId, id, secret, ...rest] = token.split(":");
  if (accountId === undefined || id === undefined || secret === undefined) return undefined;
  return rest.length === 0 ? { id, accountId } : undefined;
};

/**
 * Ends a grant: the provider revokes its tokens, the account forgets it, and
 * its live connections close, as a socket already open never shows a token
 * again. `request` is the one that ends it, and the log says why, unless the
 * grant had expired and only its remains go.
 */
const endGrant = async (
  request: Request,
  env: Env,
  oauth: OAuthHelpers,
  grant: { readonly id: string; readonly accountId: string },
  reason: GrantEnd,
): Promise<void> => {
  const store = accounts(env);
  const expired = await store.grantExpired(grant.id);
  await oauth.revokeGrant(grant.id, grant.accountId);
  if (!expired) logGrantEnded(request, grant.id, reason);
  await store.forgetGrant(grant.id);
  const vaults = await store.vaults(grant.accountId);
  await Promise.all(
    vaults.map((vault) => env.VAULT.get(env.VAULT.idFromName(vault.id)).endGrant(grant.id)),
  );
};

/** The paths that take a bearer token: the API, and MCP. */
const isResource = (path: string): boolean =>
  path.startsWith(OAUTH_ROUTES.api) || path === "/mcp" || path.startsWith("/mcp/");

const bearer = (request: Request): string | undefined => {
  const header = request.headers.get("Authorization") ?? "";
  return header.startsWith("Bearer ") ? header.slice("Bearer ".length) : undefined;
};

/** The token request's form; undefined when it is not one, and the provider says why. */
const formOf = async (request: Request): Promise<FormData | undefined> => {
  const type = request.headers.get("Content-Type") ?? "";
  if (!type.startsWith("application/x-www-form-urlencoded")) return undefined;
  const form = await fromPromise(
    () => request.clone().formData(),
    () => undefined,
  );
  return form._tag === "Ok" ? form.value : undefined;
};

/** The refresh token the provider's answer issued, if it issued one. */
const issuedRefreshToken = async (response: Response): Promise<string | undefined> => {
  const body = await fromPromise(
    () => response.clone().json<unknown>(),
    () => undefined,
  );
  if (body._tag === "Err" || !isRecord(body.value)) return undefined;
  const token = body.value["refresh_token"];
  return typeof token === "string" ? token : undefined;
};

/** The OAuth provider, for one origin. */
export type OAuth = {
  /** What the Worker hands a request to; with `onRefused`, which hears why, for that request alone. */
  readonly provider: (onRefused?: OnRefused) => {
    fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response>;
  };
  readonly helpers: () => OAuthHelpers;
};

/**
 * A client giving its refresh token `token` back (RFC 7009), as the app does
 * when it signs out. The provider revokes the tokens, and the rest of the
 * grant ends with them. Whether the token is one is asked of the account, as
 * the provider answers 200 either way. That also ends the grant when another
 * client gives the token back, which the provider leaves alone: as with a
 * retired one, the token is then in other hands.
 */
const revocation = async (
  request: Request,
  env: Env,
  oauth: OAuth,
  answer: () => Promise<Response>,
  token: string,
): Promise<Response> => {
  const grant = await accounts(env).grantOfRefreshToken(await sha256Hex(token));
  const response = await answer();
  if (response.ok && grant !== undefined) {
    await endGrant(request, env, oauth.helpers(), grant, "signedOut");
  }
  return response;
};

/** The token endpoint, with refresh token reuse detection in front; tokens are given back there too. */
const tokenEndpoint = async (
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  oauth: OAuth,
): Promise<Response> => {
  const answer = (): Promise<Response> =>
    oauth.provider((reason) => logRefused(request, reason)).fetch(request, env, ctx);
  const form = await formOf(request);
  const grantType = form?.get("grant_type");
  const givenBack = form?.get("token");
  if (!grantType && typeof givenBack === "string") {
    return revocation(request, env, oauth, answer, givenBack);
  }
  const presented = grantType === "refresh_token" ? form?.get("refresh_token") : undefined;
  const presentedHash = typeof presented === "string" ? await sha256Hex(presented) : null;
  const store = accounts(env);
  const named = typeof presented === "string" ? grantOf(presented) : undefined;
  // Asked before the grant is forgotten, and used when the provider refuses:
  // KV drops a grant as it expires, and the provider then finds none.
  const expired = named !== undefined && (await store.grantExpired(named.id));

  if (presentedHash !== null) {
    const stolen = await store.retiredRefreshToken(presentedHash);
    if (stolen !== undefined) {
      await endGrant(request, env, oauth.helpers(), stolen, "reused");
      // The provider now answers invalid_grant itself, with its CORS headers.
      const refused = await answer();
      if (expired) logRefused(request, "refresh_token_expired");
      return refused;
    }
  }

  const response = await answer();
  if (!response.ok && expired) logRefused(request, "refresh_token_expired");
  if (!response.ok || (grantType !== "refresh_token" && grantType !== "authorization_code")) {
    return response;
  }
  const issued = await issuedRefreshToken(response);
  const grant = issued === undefined ? undefined : grantOf(issued);
  if (issued !== undefined && grant !== undefined) {
    await store.refreshTokenIssued(grant, presentedHash, await sha256Hex(issued));
  }
  return response;
};

/**
 * Hands the request to the OAuth provider, watching the grants: the token
 * endpoint gets reuse detection, and a request the API or MCP accepted
 * counts as a use of its grant.
 */
export const trackGrants = async (
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  oauth: OAuth,
): Promise<Response> => {
  const url = new URL(request.url);
  if (url.pathname === OAUTH_ROUTES.token && request.method === "POST") {
    return tokenEndpoint(request, env, ctx, oauth);
  }
  const response = await oauth.provider().fetch(request, env, ctx);
  const token = isResource(url.pathname) ? bearer(request) : undefined;
  const grant = token === undefined ? undefined : grantOf(token);
  if (grant !== undefined && response.status !== 401) {
    ctx.waitUntil(accounts(env).grantUsed(grant.id));
  }
  return response;
};

/** What the account page shows about a grant. */
export type GrantView = {
  readonly id: string;
  /** The client's name, as its metadata said when the user approved it. */
  readonly clientName: string;
  /** Where the user approved it: the browser and system, roughly, as stored (sync/device-name.ts). */
  readonly device: string | undefined;
  readonly scope: readonly string[];
  readonly createdAt: number;
  /** When its client last used it, if since this server started keeping track. */
  readonly lastUsedAt: number | undefined;
};

/** What the consent page stores with a grant, for the account page. */
export type GrantMetadata = { readonly clientName: string; readonly device?: string };

const text = (record: unknown, key: string): string | undefined => {
  if (typeof record !== "object" || record === null || !(key in record)) return undefined;
  const value: unknown = Reflect.get(record, key);
  return typeof value === "string" ? value : undefined;
};

const clientNameOf = (grant: GrantSummary): string =>
  text(grant.metadata, "clientName") ?? grant.clientId;

/** The account's grants, most recently used first. */
export const accountGrants = async (
  env: Env,
  oauth: OAuthHelpers,
  accountId: string,
): Promise<GrantView[]> => {
  const grants = await providerGrants(oauth, accountId);
  const lastUsed = await accounts(env).grantsLastUsed(accountId);
  return grants
    .map((grant): GrantView => ({
      id: grant.id,
      clientName: clientNameOf(grant),
      device: text(grant.metadata, "device"),
      scope: grant.scope,
      createdAt: grant.createdAt * 1000,
      lastUsedAt: lastUsed[grant.id],
    }))
    .toSorted((a, b) => (b.lastUsedAt ?? b.createdAt) - (a.lastUsedAt ?? a.createdAt));
};

/** `accountGrants`, for a handler behind the provider, which is not given its helpers. */
export const grantsOf = async (origin: string, env: Env, accountId: string): Promise<GrantView[]> =>
  accountGrants(
    env,
    oauthHelpers(origin, env, async () => new Response(null, { status: 404 })),
    accountId,
  );

/**
 * A grant as a device (裝置) is named wherever a change is told apart by
 * who made it (the activity log): the client and where it was approved,
 * in the form of sync/device-name.ts.
 */
export const deviceName = (grant: GrantView): string =>
  deviceNameOf(grant.clientName, grant.device);

/** The account has no grant with this ID. */
export class GrantNotFound {
  readonly _tag = "GrantNotFound";
  constructor(readonly grantId: string) {}
}

/** Revokes one of the account's grants, as `request` asks: its tokens stop working at once. */
export const revokeGrant = async (
  request: Request,
  env: Env,
  oauth: OAuthHelpers,
  accountId: string,
  grantId: string,
): AsyncResult<void, GrantNotFound> => {
  const grants = await accountGrants(env, oauth, accountId);
  if (!grants.some((grant) => grant.id === grantId)) return err(new GrantNotFound(grantId));
  await endGrant(request, env, oauth, { id: grantId, accountId }, "revoked");
  return ok(undefined);
};

const SYSTEMS: readonly (readonly [RegExp, string])[] = [
  [/iPhone|iPad/, "iOS"],
  [/Android/, "Android"],
  [/CrOS/, "ChromeOS"],
  [/Mac OS X|Macintosh/, "macOS"],
  [/Windows/, "Windows"],
  [/Linux/, "Linux"],
];
const BROWSERS: readonly (readonly [RegExp, string])[] = [
  [/Edg\//, "Edge"],
  [/Firefox\//, "Firefox"],
  [/Chrome\//, "Chrome"],
  [/Safari\//, "Safari"],
];

/** A short description of the browser that sent `userAgent`, in the form of sync/device-name.ts. */
export const deviceOf = (userAgent: string | null): string | undefined => {
  if (userAgent === null) return undefined;
  const system = SYSTEMS.find(([pattern]) => pattern.test(userAgent))?.[1];
  const browser = BROWSERS.find(([pattern]) => pattern.test(userAgent))?.[1];
  if (system === undefined && browser === undefined) return undefined;
  if (system === undefined) return browser;
  return browser === undefined ? system : browserOnSystem({ browser, system });
};
