// Remote mode on a Kushi server: signing in with OAuth 2.1 and PKCE, the app
// identified by its client ID metadata document, then opening a vault on the
// server through the Kushi server adapter. An app on the server's own origin
// and one on another origin sign in the same way (ADR 0012).
import {
  type AsyncResult,
  err,
  fromPromise,
  mapError,
  match,
  ok,
  type Result,
  tryCatch,
} from "@kushi/core/lib/result/index.ts";
import {
  API_VERSION_HEADER,
  createHttpServerVault,
  standardSockets,
  type Fetch,
  type HttpResponse,
  type VaultSummary,
  apiPaths,
} from "@kushi/core/sync/http-server-vault.ts";
import {
  type Deletion,
  parseContents,
  parseVault,
  parseVaults,
} from "@kushi/core/sync/server-vaults.ts";
import {
  API_VERSION,
  checkApiVersion,
  type ServerVault,
  type VaultAdapter,
  createSyncLog,
} from "@kushi/core/sync/index.ts";
import type { DiagnosticId } from "@kushi/core/sync/diagnostics/index.ts";
import { eventsPath, parseEventsBody } from "@kushi/core/sync/events-http.ts";
import type { DayRange } from "@kushi/core/sync/kept-events.ts";
import {
  attachmentDatabaseOf,
  clearAttachments,
  indexedDbAttachmentCache,
} from "./attachment-cache.ts";
import { type Diagnostics, noDiagnostics } from "./diagnostics.ts";
import { createEventsSource, eventsDatabaseOf } from "./events-source.ts";
import { createPublishingSource } from "./publishing-source.ts";
import { kushiServerAdapter } from "./kushi-server-vault.ts";
import { cacheKeyOf, indexedDbCache, type LocalCache, serverCaches } from "./local-cache.ts";
import { offlineAccessSetting, readOfflineAccess, writeOfflineAccess } from "./offline-access.ts";
import type { DirectoryPicker } from "./local-vault-source.ts";
import { localCopySource } from "./local-copy-source.ts";
import { sha256Hex } from "./sha256.ts";
import {
  indexedDbLocalCopyMemory,
  type LocalCopyMemory,
  type LocalCopyRecord,
  readLocalCopyRecord,
  writeLocalCopyRecord,
} from "./local-copy-memory.ts";
import type { LastingTrouble, ServerStanding, SyncedAdapter } from "./remote-vault.ts";
import { tellingRefusals } from "./telling-refusals.ts";
import {
  type GoneVault,
  ServerRequestFailed,
  type ServerSignIn,
  type ServerTrouble,
  type ServerVaults,
  SignInFailed,
  MoreUnsent,
  SignOutFailed,
  type VaultList,
  type VaultSource,
  type VaultStart,
} from "./vault-source.ts";
import { isRecord } from "@kushi/core/lib/record/index.ts";
import { LANGUAGE_PARAMETER } from "@kushi/core/lib/i18n/index.ts";
import { t } from "../lib/i18n/index.ts";
import type { CopyMark } from "@kushi/core/core/saving/index.ts";

/** Where the app's client ID metadata document is, on the app's origin (the server's oauth/clients.ts serves it). */
export const APP_CLIENT_PATH = "/oauth/clients/app.json";
/** Where the server sends the browser back with the authorization code: a path of the app. */
export const OAUTH_CALLBACK_PATH = "/oauth-callback";

/** Settings kept across visits; reading or writing one never fails. */
export type SettingStore = {
  readonly read: (key: string) => string | undefined;
  readonly write: (key: string, value: string | undefined) => void;
};

/**
 * Opens a vault on a server over the protocol. With `operation`, the ID of an
 * operation of the Diagnostic Log, every request it makes is part of that one;
 * `inSync` when that is a sync, which tells of the files it sends and fetches.
 */
export type OpenServerVault = (options: {
  readonly server: string;
  readonly vault: string;
  readonly accessToken: () => Promise<string>;
  readonly operation?: DiagnosticId | undefined;
  readonly inSync?: boolean;
}) => ServerVault;

export type KushiServerOptions = {
  /** The origin this app is served from: its client ID and redirect URI are there. */
  readonly appOrigin: string;
  readonly fetch: Fetch;
  readonly settings: SettingStore;
  /** What the names of conflict copies have after the note's, in the interface's language. */
  readonly copyMark: CopyMark;
  /** Leaves the app for `url`, the server's sign-in page. */
  readonly redirect: (url: string) => void;
  /** The query the page was opened with at OAUTH_CALLBACK_PATH, coming back from signing in. */
  readonly callback?: string | undefined;
  /** A vault on the server; by default over HTTP, tests pass the in-memory server. */
  readonly openVault?: OpenServerVault;
  /** The time now, in milliseconds. */
  readonly now?: () => number;
  /** Waits before connecting again after the live connection dropped; by default longer each time. */
  readonly reconnectWait?: (attempt: number) => Promise<void>;
  /** Runs a token refresh alone; by default under a Web Lock shared by every tab. */
  readonly exclusively?: <T>(refresh: () => Promise<T>) => Promise<T>;
  /**
   * The IndexedDB database of the local cache (本機快取), which also names
   * those of the attachments and the events; tests give each device its own.
   */
  readonly cache?: string;
  /**
   * Picks a folder on this computer to sync a vault to (同步到電腦上的目錄);
   * without one, or where the browser has no picker, it is not offered.
   */
  readonly picker?: DirectoryPicker;
  /** Where the folder each vault syncs to is remembered; IndexedDB by default. */
  readonly localCopies?: LocalCopyMemory;
  /** How long after a change made in Kushi a Local Copy syncs (ms); tests give 0. */
  readonly syncDelay?: number;
  /** How often a Local Copy looks at its folder for changes made outside Kushi (ms). */
  readonly lookEvery?: number;
  /** Where what this does is recorded (診斷紀錄); nowhere by default. */
  readonly diagnostics?: Diagnostics;
  /**
   * Deletes what the app itself keeps of vaults, by name, but for those
   * named: a vault was deleted for good (`ServerSignIn.signOut` has its own).
   */
  readonly forgetVaults?: (kept: readonly string[]) => void;
};

const CONNECTION_KEY = "kushi-server";
/** The vault opened last, a folder on this computer or a vault on the server. */
const LAST_VAULT_KEY = "kushi-last-vault";
const SIGN_IN_KEY = "kushi-server-sign-in";
/** The server that has publishing (發布), as it said when last asked. */
const PUBLISHING_KEY = "kushi-publishing-server";
/** The server whose trash has a page (垃圾桶), as it said when last asked. */
const TRASH_KEY = "kushi-trash-server";
/** The server that says who made each version (修改紀錄), as it said when last asked. */
const CHANGE_HISTORY_KEY = "kushi-change-history-server";
const CACHE_DATABASE = "kushi-cache";
/** A token this close to expiring is refreshed before it is used. */
const EXPIRY_MARGIN_MS = 60_000;
/** How long signing out waits for the server to hear of it: this device is signed out either way. */
const GIVE_BACK_LIMIT_MS = 5_000;

type Tokens = { readonly access: string; readonly refresh: string; readonly expiresAt: number };
type Connection = {
  readonly server: string;
  readonly tokenEndpoint: string;
  readonly tokens: Tokens;
  /**
   * The vault opened last, as an older Kushi kept it with the sign-in;
   * now kept on its own (LastVault), and read only where that is not set.
   */
  readonly vault?: VaultSummary;
};
/**
 * The vault opened last: a folder on this computer (which one, local mode
 * remembers) or a vault on the server signed in to; none after signing out,
 * when the app starts on the vault list.
 */
type LastVault =
  | { readonly kind: "local" }
  | { readonly kind: "none" }
  | { readonly kind: "server"; readonly vault: VaultSummary };
type PendingSignIn = {
  readonly server: string;
  readonly tokenEndpoint: string;
  readonly verifier: string;
  readonly state: string;
};

// Parsing what storage and the server give ----------------------------------

const stringAt = (record: Record<string, unknown>, key: string): string | undefined => {
  const value = record[key];
  return typeof value === "string" ? value : undefined;
};

/** JSON.parse threw: the text is not JSON. */
class NotJson {
  readonly _tag = "NotJson";
  constructor(readonly cause: unknown) {}
}

/** `text` parsed as JSON; undefined when there is none or it is not JSON. */
const parseJson = (text: string | undefined): unknown =>
  text === undefined
    ? undefined
    : match(
        tryCatch(
          (): unknown => JSON.parse(text),
          (cause) => new NotJson(cause),
        ),
        { Ok: ({ value }) => value, Err: () => undefined },
      );

const parseTokens = (value: unknown): Tokens | undefined => {
  if (!isRecord(value)) return undefined;
  const access = stringAt(value, "access");
  const refresh = stringAt(value, "refresh");
  const expiresAt = value["expiresAt"];
  if (access === undefined || refresh === undefined || typeof expiresAt !== "number") {
    return undefined;
  }
  return { access, refresh, expiresAt };
};

const parseConnection = (value: unknown): Connection | undefined => {
  if (!isRecord(value)) return undefined;
  const server = stringAt(value, "server");
  const tokenEndpoint = stringAt(value, "tokenEndpoint");
  const tokens = parseTokens(value["tokens"]);
  if (server === undefined || tokenEndpoint === undefined || tokens === undefined) {
    return undefined;
  }
  const vault = parseVault(value["vault"]);
  return { server, tokenEndpoint, tokens, ...(vault === undefined ? {} : { vault }) };
};

const parseLastVault = (value: unknown): LastVault | undefined => {
  if (!isRecord(value)) return undefined;
  if (value["kind"] === "local" || value["kind"] === "none") return { kind: value["kind"] };
  const vault = parseVault(value["vault"]);
  return value["kind"] === "server" && vault !== undefined ? { kind: "server", vault } : undefined;
};

const parsePending = (value: unknown): PendingSignIn | undefined => {
  if (!isRecord(value)) return undefined;
  const server = stringAt(value, "server");
  const tokenEndpoint = stringAt(value, "tokenEndpoint");
  const verifier = stringAt(value, "verifier");
  const state = stringAt(value, "state");
  if (
    server === undefined ||
    tokenEndpoint === undefined ||
    verifier === undefined ||
    state === undefined
  ) {
    return undefined;
  }
  return { server, tokenEndpoint, verifier, state };
};

/** What the token endpoint answers, as tokens that expire `expires_in` seconds from `now`. */
const parseTokenResponse = (value: unknown, now: number): Tokens | undefined => {
  if (!isRecord(value)) return undefined;
  const access = stringAt(value, "access_token");
  const refresh = stringAt(value, "refresh_token");
  const expiresIn = value["expires_in"];
  if (access === undefined || refresh === undefined) return undefined;
  return {
    access,
    refresh,
    expiresAt: now + (typeof expiresIn === "number" ? expiresIn : 3600) * 1000,
  };
};

// PKCE ----------------------------------------------------------------------

const base64Url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");

const randomString = (): string => base64Url(crypto.getRandomValues(new Uint8Array(32)));

/** The S256 code challenge of `verifier` (RFC 7636). */
const challengeOf = async (verifier: string): Promise<string> =>
  base64Url(
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))),
  );

// The server ----------------------------------------------------------------

/** The request failed, or the answer was not what the server should say. */
class BadAnswer {
  readonly _tag = "BadAnswer";
  constructor(readonly cause: unknown) {}
}

/** The server answered a request with an error status. */
class Refused {
  readonly _tag = "Refused";
  constructor(readonly status: number) {}
}

/** `address` as a server's origin: `kushi.example.com` is taken as https. */
const originOf = (address: string): string | undefined => {
  const trimmed = address.trim();
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  if (!URL.canParse(withScheme)) return undefined;
  const url = new URL(withScheme);
  return url.protocol === "https:" || url.protocol === "http:" ? url.origin : undefined;
};

/**
 * A Kushi server, spoken to with `fetch`: its version, its authorization
 * server's endpoints, its token endpoint and its list of vaults.
 */
const serverAt = (server: string, fetch: Fetch) => {
  const send = async (
    url: string,
    init: Parameters<Fetch>[1],
  ): AsyncResult<HttpResponse, BadAnswer> =>
    fromPromise(
      () => fetch(url, init),
      (cause) => new BadAnswer(cause),
    );

  const json = async (response: HttpResponse): AsyncResult<unknown, BadAnswer> =>
    fromPromise(
      () => response.json(),
      (cause) => new BadAnswer(cause),
    );

  /** The body of a successful response to `url`, parsed by `parse`. */
  const answer = async <T>(
    url: string,
    init: Parameters<Fetch>[1],
    parse: (value: unknown) => T | undefined,
  ): AsyncResult<T, BadAnswer | Refused> => {
    const response = await send(url, init);
    if (response._tag === "Err") return response;
    if (response.value.status < 200 || response.value.status >= 300) {
      return err(new Refused(response.value.status));
    }
    const body = await json(response.value);
    if (body._tag === "Err") return body;
    const parsed = parse(body.value);
    return parsed === undefined ? err(new BadAnswer(body.value)) : ok(parsed);
  };

  /** The headers of a request to the API with `token`. */
  const asked = (token: string) => ({
    Authorization: `Bearer ${token}`,
    [API_VERSION_HEADER]: String(API_VERSION),
  });

  return {
    /** Whether this app can talk to the server: the trouble when it cannot. */
    compatibility: async (): Promise<ServerTrouble | undefined> => {
      const version = await answer(
        `${server}/.well-known/kushi`,
        { method: "GET", headers: {} },
        (value) =>
          isRecord(value) && typeof value["apiVersion"] === "number"
            ? value["apiVersion"]
            : undefined,
      );
      if (version._tag === "Err") return "unreachable";
      return match(checkApiVersion(version.value), {
        Ok: () => undefined,
        Err: ({ error }) => (error.server < error.client ? "outdatedServer" : "outdatedApp"),
      });
    },
    /** The authorization server's endpoints (RFC 8414). */
    endpoints: () =>
      answer(
        `${server}/.well-known/oauth-authorization-server`,
        { method: "GET", headers: {} },
        (value) => {
          if (!isRecord(value)) return undefined;
          const authorize = stringAt(value, "authorization_endpoint");
          const token = stringAt(value, "token_endpoint");
          return authorize === undefined || token === undefined ? undefined : { authorize, token };
        },
      ),
    /** Asks the token endpoint for tokens with the form `fields`. */
    tokens: (tokenEndpoint: string, fields: Record<string, string>, now: number) =>
      answer(
        tokenEndpoint,
        {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams(fields).toString(),
        },
        (value) => parseTokenResponse(value, now),
      ),
    /**
     * Gives the refresh token back (RFC 7009), which ends this device's
     * sign-in on the server. Revoking is at the token endpoint, where the
     * server has it.
     */
    giveBack: (tokenEndpoint: string, refresh: string, clientId: string) =>
      send(tokenEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          token: refresh,
          token_type_hint: "refresh_token",
          client_id: clientId,
        }).toString(),
      }),
    /** The vaults the token may reach, and those deleted. */
    vaults: (token: string) =>
      answer(`${server}${apiPaths.vaults}`, { method: "GET", headers: asked(token) }, parseVaults),
    /** What a vault has in it. */
    contents: (token: string, vault: string) =>
      answer(
        `${server}${apiPaths.contents(vault)}`,
        { method: "GET", headers: asked(token) },
        parseContents,
      ),
    /** Deletes a vault. */
    deleteVault: async (token: string, vault: string): AsyncResult<void, BadAnswer | Refused> => {
      const answered = await send(`${server}${apiPaths.vault(vault)}`, {
        method: "DELETE",
        headers: asked(token),
      });
      if (answered._tag === "Err") return answered;
      const { status } = answered.value;
      return status >= 200 && status < 300 ? ok(undefined) : err(new Refused(status));
    },
    /** Restores a deleted vault. */
    restoreVault: (token: string, vault: string) =>
      answer(
        `${server}${apiPaths.restore(vault)}`,
        { method: "POST", headers: asked(token) },
        parseVault,
      ),
    /** The events (行程) on these days. */
    events: (token: string, { first, last }: DayRange) =>
      answer(
        `${server}${eventsPath(first, last)}`,
        { method: "GET", headers: asked(token) },
        parseEventsBody,
      ),
    /** Creates a vault named `name`. */
    createVault: (token: string, name: string) =>
      answer(
        `${server}${apiPaths.vaults}`,
        {
          method: "POST",
          headers: { ...asked(token), "Content-Type": "application/json" },
          body: JSON.stringify({ name }),
        },
        parseVault,
      ),
  };
};

// The source ----------------------------------------------------------------

/**
 * `local` with remote mode on a Kushi server added: `start` comes back to
 * the server signed in to last time, or finishes a sign-in the page came
 * back from, and goes to `local` otherwise.
 */
export const withKushiServer = (local: VaultSource, options: KushiServerOptions): VaultSource => {
  const now = options.now ?? Date.now;
  const clientId = `${options.appOrigin}${APP_CLIENT_PATH}`;
  const redirectUri = `${options.appOrigin}${OAUTH_CALLBACK_PATH}`;
  const diagnostics = options.diagnostics ?? noDiagnostics;
  const serverFetch = diagnostics.fetch(options.fetch);
  const openUnwatched: OpenServerVault =
    options.openVault ??
    (({ operation, inSync, ...at }) =>
      createHttpServerVault({
        ...at,
        fetch: diagnostics.fetch(options.fetch, {
          place: { server: at.server, vault: at.vault },
          operation,
          inSync,
        }),
        openSocket: standardSockets(WebSocket),
        hash: sha256Hex,
      }));

  const loadConnection = () => parseConnection(parseJson(options.settings.read(CONNECTION_KEY)));
  const saveConnection = (connection: Connection | undefined) =>
    options.settings.write(
      CONNECTION_KEY,
      connection === undefined ? undefined : JSON.stringify(connection),
    );
  const loadLast = () => parseLastVault(parseJson(options.settings.read(LAST_VAULT_KEY)));
  const saveLast = (last: LastVault | undefined) =>
    options.settings.write(LAST_VAULT_KEY, last === undefined ? undefined : JSON.stringify(last));

  /**
   * Runs `refresh` holding a lock every tab of this app shares, so a refresh
   * token is never sent twice: the server takes a refresh token used again
   * as stolen and revokes the whole grant.
   */
  const exclusively =
    options.exclusively ??
    (<T>(refresh: () => Promise<T>): Promise<T> =>
      navigator.locks.request("kushi-server-token", refresh));

  /** The refresh token the server said it no longer takes: this device's sign-in has ended. */
  let ended: string | undefined;
  /** How the versions of this app and the server are too far apart, once the server said so. */
  let outdated: Exclude<LastingTrouble, "signedOut"> | undefined;
  const standingListeners = new Set<() => void>();
  const standingChanged = () => {
    for (const listener of standingListeners) listener();
  };
  const standing: ServerStanding = {
    // Signed in again, here or in another tab, there is another refresh token.
    trouble: () =>
      outdated ??
      (ended !== undefined && loadConnection()?.tokens.refresh === ended ? "signedOut" : undefined),
    subscribe: (listener) => {
      standingListeners.add(listener);
      return () => standingListeners.delete(listener);
    },
  };

  /** The vaults this device knows to be deleted from the server, by ID. */
  const deletions = new Map<string, Deletion>();
  /** When the vaults restored here were deleted, by ID: an answer from before that may still come. */
  const restored = new Map<string, number>();
  const isDeleted = (server: string, vault: string, { deletedAt, by }: Deletion) => {
    if (deletedAt <= (restored.get(vault) ?? -1) || deletions.get(vault)?.deletedAt === deletedAt) {
      return;
    }
    deletions.set(vault, { deletedAt, ...(by === undefined ? {} : { by }) });
    void copies.leaveFolder(server, vault);
    standingChanged();
  };
  const isNotDeleted = (vault: string) => {
    if (deletions.delete(vault)) standingChanged();
  };
  /** Whether a server has something newer servers do, as it answers; `key` keeps the one that last did. */
  const serverHaving = (key: string) => {
    /** What the server answered since the app opened. */
    let answered: { readonly server: string; readonly has: boolean } | undefined;
    const has = (server: string): boolean | undefined =>
      answered?.server === server
        ? answered.has
        : options.settings.read(key) === server || undefined;
    const tells = (server: string, said: boolean) => {
      const before = has(server);
      answered = { server, has: said };
      options.settings.write(key, said ? server : undefined);
      if (said !== before) standingChanged();
    };
    return { has, tells };
  };
  const trashPage = serverHaving(TRASH_KEY);
  const changeHistory = serverHaving(CHANGE_HISTORY_KEY);
  const standingOfVault = (server: string, vault: VaultSummary): ServerStanding => ({
    ...standing,
    deleted: () => deletions.get(vault.id),
    hasTrashPage: () => trashPage.has(server),
    hasChangeHistory: () => changeHistory.has(server),
  });

  const isOutdated = (trouble: typeof outdated) => {
    if (outdated === trouble) return;
    outdated = trouble;
    standingChanged();
  };

  /**
   * Trades the refresh token of `connection` for new tokens, and gives the
   * access token there is then: the old one when that failed. Runs under the
   * lock (`exclusively`).
   */
  const renew = async (connection: Connection): Promise<string> => {
    const { refresh, access } = connection.tokens;
    const refreshed = await serverAt(connection.server, serverFetch).tokens(
      connection.tokenEndpoint,
      {
        grant_type: "refresh_token",
        refresh_token: refresh,
        client_id: clientId,
        resource: connection.server,
      },
      now(),
    );
    if (refreshed._tag === "Err") {
      // 400 is the server's own word on the token (RFC 6749); anything else may pass.
      if (refreshed.error._tag === "Refused" && refreshed.error.status === 400) {
        ended = refresh;
        standingChanged();
      }
      return access;
    }
    // Signed out meanwhile: these must not sign the device in again.
    if (loadConnection()?.tokens.refresh !== refresh) return loadConnection()?.tokens.access ?? "";
    saveConnection({ ...connection, tokens: refreshed.value });
    return refreshed.value.access;
  };

  /**
   * The server refused the access token `used`: finds out whether the sign-in
   * has ended, or only that token has, which another then replaces.
   */
  const checkSignIn = (used: string): Promise<void> =>
    exclusively(async () => {
      const connection = loadConnection();
      if (connection?.tokens.access !== used || connection.tokens.refresh === ended) return;
      await renew(connection);
    });

  /** Asks the server whether it still has a vault opened without it, by the vault's ID. */
  const askIfGone = new Map<string, () => void>();

  /** A vault on the server whose refusals tell how this device stands with it. */
  const openVault: OpenServerVault = (at) => {
    let used = "";
    const accessTokenUsed = async () => {
      used = await at.accessToken();
      return used;
    };
    return tellingRefusals(openUnwatched({ ...at, accessToken: accessTokenUsed }), {
      refused: (error) => {
        if (error._tag === "Unauthenticated") void checkSignIn(used);
        else if (error._tag === "Forbidden") {
          if (error.deleted === undefined) askIfGone.get(at.vault)?.();
          else isDeleted(at.server, at.vault, error.deleted);
        } else isOutdated(error.server < error.client ? "outdatedServer" : "outdatedApp");
      },
      taken: () => {
        // Updated since, where it was too old.
        isOutdated(undefined);
        // Restored on another device; or this was asked before it was deleted: the list tells.
        const connection = deletions.has(at.vault) ? loadConnection() : undefined;
        if (connection !== undefined) void askServer(connection);
      },
    });
  };

  /**
   * The access token of the connection, refreshed first when it is about to
   * expire. A refresh that fails gives the old token, which the server then
   * refuses: the request fails as any refused request does.
   */
  const accessToken = async (): Promise<string> => {
    const fresh = (connection: Connection | undefined) =>
      connection === undefined || connection.tokens.expiresAt - EXPIRY_MARGIN_MS > now();
    const known = loadConnection();
    if (fresh(known)) return known?.tokens.access ?? "";
    return exclusively(async () => {
      // Another tab, or another request here, may have refreshed it meanwhile.
      const connection = loadConnection();
      if (connection === undefined || fresh(connection)) return connection?.tokens.access ?? "";
      return connection.tokens.refresh === ended ? connection.tokens.access : renew(connection);
    });
  };

  diagnostics.signedInWith(async (server) =>
    loadConnection()?.server === server ? accessToken() : undefined,
  );
  // The vault this start goes to, when it is one on the server: what goes
  // wrong before it opens is about it too, and is sent once anything can be.
  const starting = loadConnection();
  const lastOpened = loadLast();
  const startingVault =
    lastOpened === undefined
      ? starting?.vault
      : lastOpened.kind === "server"
        ? lastOpened.vault
        : undefined;
  if (starting !== undefined && startingVault !== undefined) {
    diagnostics.openVault({ server: starting.server, vault: startingVault.id });
  }

  const cacheDatabase = options.cache ?? CACHE_DATABASE;
  const cacheOf = (server: string, vault: VaultSummary): LocalCache =>
    // Signed out, here or in another tab, what is still under way keeps nothing more.
    indexedDbCache(
      cacheDatabase,
      cacheKeyOf(server, vault.id),
      () => loadConnection()?.server === server,
    );

  const attachmentDatabase = attachmentDatabaseOf(cacheDatabase);
  /** The attachments shown, of every vault on `server`; signed out, nothing more, as in `cacheOf`. */
  const attachmentsOf = (server: string) =>
    indexedDbAttachmentCache(attachmentDatabase, {
      keeps: () => loadConnection()?.server === server,
    });

  /** The events (行程) of the account signed in to, for each of its vaults. */
  const calendarEvents = createEventsSource({
    database: eventsDatabaseOf(cacheDatabase),
    ask: async (days) => {
      const connection = loadConnection();
      return connection === undefined
        ? err(new Refused(401))
        : serverAt(connection.server, serverFetch).events(await accessToken(), days);
    },
    now,
    keeps: () => loadConnection() !== undefined,
  });

  const publishing = (server: string, vault: VaultSummary) =>
    createPublishingSource({
      server,
      vault: vault.id,
      fetch: serverFetch,
      accessToken,
      supported: {
        read: () => options.settings.read(PUBLISHING_KEY) === server,
        write: (has) => options.settings.write(PUBLISHING_KEY, has ? server : undefined),
      },
    });

  /** Whether the vault opened last in this tab is a folder on this computer, which signing out leaves alone. */
  let onLocalFolder = false;

  const localCopies = options.localCopies ?? indexedDbLocalCopyMemory();
  const copies = localCopySource({
    settings: options.settings,
    copyMark: options.copyMark,
    localCopies,
    showDirectoryPicker: options.picker?.showDirectoryPicker,
    serverVault: (server, vault, sync) =>
      openVault({
        server,
        vault: vault.id,
        accessToken,
        ...(sync === undefined ? {} : { operation: sync, inSync: true }),
      }),
    syncLog: (server, vault) =>
      createSyncLog({
        recorder: diagnostics.recorderFor({ server, vault: vault.id }),
        elapsed: () => performance.now(),
        after: (ms, run) => {
          const timer = setTimeout(run, ms);
          return () => clearTimeout(timer);
        },
      }),
    fromServer: (server, vault) => vaultOn(server, vault),
    calendarEvents,
    standing: standingOfVault,
    publishing,
    ...(options.syncDelay === undefined ? {} : { syncDelay: options.syncDelay }),
    ...(options.lookEvery === undefined ? {} : { lookEvery: options.lookEvery }),
  });

  const vaultOn = (server: string, vault: VaultSummary): SyncedAdapter => {
    const at = { server, vault: vault.id, accessToken };
    return kushiServerAdapter(vault.name, openVault(at), {
      serverFor: (operation) => openVault({ ...at, operation }),
      copyMark: options.copyMark,
      cache: cacheOf(server, vault),
      attachments: attachmentsOf(server),
      calendarEvents,
      publishing: publishing(server, vault),
      standing: standingOfVault(server, vault),
      server,
      vaultId: vault.id,
      recorder: diagnostics.recorderFor({ server, vault: vault.id }),
      offlineAccess: offlineAccessSetting(options.settings, server, vault.id),
      ...(options.reconnectWait === undefined ? {} : { reconnectWait: options.reconnectWait }),
      ...(options.picker?.showDirectoryPicker === undefined
        ? {}
        : { syncToFolder: copies.syncToFolder(server, vault) }),
    });
  };

  /** The vault on the server this tab has open, by ID; undefined on the vault list. */
  let openNow: string | undefined;

  /**
   * `vault` on `server` as this device keeps it: from its folder on this
   * computer when it syncs to one, else from the server.
   */
  const openOn: typeof copies.open = (at, vault) => {
    openNow = vault.id;
    return copies.open(at, vault);
  };

  /**
   * Exchanges the code the server sent back for tokens, and keeps them;
   * the server, with why it cannot be used, when that failed.
   */
  const finishSignIn = async (query: string): Promise<ServerVaults | undefined> => {
    const pending = parsePending(parseJson(options.settings.read(SIGN_IN_KEY)));
    options.settings.write(SIGN_IN_KEY, undefined);
    const params = new URLSearchParams(query);
    const code = params.get("code");
    // Not a sign-in this app started: as if the page opened anywhere else.
    if (pending === undefined || params.get("state") !== pending.state) return undefined;
    const signedOut = { _tag: "Trouble", server: pending.server, trouble: "signedOut" } as const;
    if (code === null) return signedOut;
    const tokens = await serverAt(pending.server, serverFetch).tokens(
      pending.tokenEndpoint,
      {
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri,
        client_id: clientId,
        code_verifier: pending.verifier,
        resource: pending.server,
      },
      now(),
    );
    if (tokens._tag === "Err") return signedOut;
    // It may be another account, or another server: its events are not these.
    // Nothing waits for it, as what is read from now on is kept after it.
    void calendarEvents.clear();
    // Signed in again where the sign-in had ended: back to the vault that was open.
    const last = loadLast();
    const isBack = last?.kind === "server" && loadConnection()?.server === pending.server;
    saveConnection({
      server: pending.server,
      tokenEndpoint: pending.tokenEndpoint,
      tokens: tokens.value,
    });
    // Otherwise the next start goes to the server, not the folder opened last.
    if (!isBack) saveLast(undefined);
    return undefined;
  };

  /** The Local Copy of `vault` on `server`, for its row; nothing when it syncs to no folder. */
  const localCopyOf = (server: string, vault: string): { readonly localCopy?: LocalCopyRecord } => {
    if (readOfflineAccess(options.settings, server, vault) !== "folder") return {};
    const record = readLocalCopyRecord(options.settings, server, vault);
    return record === undefined ? {} : { localCopy: record };
  };

  /**
   * Deletes what this device keeps of the vaults deleted for good (`purged`),
   * but the one open now, which the person may still copy from; `kept` names
   * the vaults there still are.
   */
  const clearPurged = async (
    server: string,
    purged: readonly string[],
    kept: readonly VaultSummary[],
  ) => {
    let cleared = false;
    for (const vault of purged) {
      if (vault === openNow) continue;
      const hadCopy = readLocalCopyRecord(options.settings, server, vault) !== undefined;
      cleared = (await serverCaches(cacheDatabase, server).remove(vault)) || hadCopy || cleared;
      writeLocalCopyRecord(options.settings, server, vault, undefined);
      await localCopies.forget(server, vault);
      writeOfflineAccess(options.settings, server, vault, "opened");
      deletions.delete(vault);
    }
    if (!cleared) return;
    // Kept by what they hold, whichever vaults have them: those of the others are kept again as they are seen.
    await clearAttachments(attachmentDatabase);
    const folders = (await local.list()).folders;
    options.forgetVaults?.([...folders, ...kept].map(({ name }) => name));
  };

  /** The vaults on the server signed in to, or why it cannot be used now. */
  const askServer = async (connection: Connection): Promise<ServerVaults> => {
    const server = connection.server;
    const trouble = await serverAt(server, serverFetch).compatibility();
    if (trouble !== undefined) return { _tag: "Trouble", server, trouble };
    // Listing the vaults also finds out whether the server still accepts this sign-in.
    const vaults = await serverAt(server, serverFetch).vaults(await accessToken());
    if (vaults._tag === "Err") {
      const signedOut = vaults.error._tag === "Refused" && vaults.error.status === 401;
      return { _tag: "Trouble", server, trouble: signedOut ? "signedOut" : "unreachable" };
    }
    const { vaults: there, deleted, purged = [] } = vaults.value;
    trashPage.tells(server, vaults.value.trashPage === true);
    changeHistory.tells(server, vaults.value.changeHistory === true);
    for (const vault of deleted ?? []) isDeleted(server, vault.id, vault);
    for (const { id } of there) {
      isNotDeleted(id);
      // Left from before it was deleted and restored: it no longer syncs to that folder.
      if (readOfflineAccess(options.settings, server, id) !== "folder") {
        writeLocalCopyRecord(options.settings, server, id, undefined);
      }
    }
    await clearPurged(server, purged, [...there, ...(deleted ?? [])]);
    return {
      _tag: "SignedIn",
      server,
      vaults: there.map((vault) => ({
        ...vault,
        offlineAccess: readOfflineAccess(options.settings, server, vault.id),
        ...localCopyOf(server, vault.id),
      })),
      ...(deleted === undefined ? {} : { deleted }),
    };
  };

  /** Opens `vault` on the server, remembering it as the vault opened last. */
  const openOnServer = (server: string, vault: VaultSummary): Promise<VaultAdapter> => {
    onLocalFolder = false;
    saveLast({ kind: "server", vault: { id: vault.id, name: vault.name } });
    return openOn(server, vault);
  };

  /** Whether the vault `id` on the server is the one opened last, which the next start comes back to. */
  const isLastOpened = (id: string): boolean => {
    const last = loadLast();
    return last?.kind === "server" && last.vault.id === id;
  };

  const leave: ServerSignIn["leave"] = (id) => {
    if (openNow === id) openNow = undefined;
    if (isLastOpened(id)) saveLast(undefined);
  };

  const deletedElsewhere: ServerSignIn["deletedElsewhere"] = async ({ id, name }) => {
    const connection = loadConnection();
    const deletion = deletions.get(id);
    if (connection === undefined || deletion === undefined) return undefined;
    const { server } = connection;
    const folder = readLocalCopyRecord(options.settings, server, id)?.folder;
    return {
      vault: { id, name, ...deletion },
      unsent: await serverCaches(cacheDatabase, server).unsentIn(id),
      ...(folder === undefined ? {} : { folder }),
    };
  };

  /**
   * `vault`, opened as this device has it, is gone from the server, or out of
   * this sign-in's reach (`VaultStart`'s `gone`). The server is asked now,
   * and again whenever it refuses a request for the vault. That it takes
   * nothing from this device at all is told by `standing`.
   */
  const goneLater = (connection: Connection, vault: VaultSummary): Promise<GoneVault> => {
    const gone = Promise.withResolvers<GoneVault>();
    const isLast = () => isLastOpened(vault.id);
    const ask = async () => {
      const answer = await askServer(connection);
      if (answer._tag === "Trouble") {
        if (answer.trouble === "signedOut") {
          await checkSignIn(loadConnection()?.tokens.access ?? "");
        } else if (answer.trouble !== "unreachable") isOutdated(answer.trouble);
        return;
      }
      // `standing` tells of it.
      if (deletions.has(vault.id)) return;
      const there = answer.vaults.find(({ id }) => id === vault.id);
      if (there === undefined) {
        const left = () => leave(vault.id);
        gone.resolve({ list: { ...(await local.list()), server: answer }, left });
      } else if (isLast()) {
        // Under another name by now, the next start has it.
        saveLast({ kind: "server", vault: { id: there.id, name: there.name } });
      }
    };
    let asking: Promise<void> | undefined;
    const askOnce = () => {
      asking ??= ask().finally(() => {
        asking = undefined;
      });
    };
    askIfGone.set(vault.id, askOnce);
    askOnce();
    return gone.promise;
  };

  /**
   * Where the app stands on the server signed in to, which the vault opened
   * last is on, or was when nothing says otherwise. That vault, at once, where
   * this device kept its file list, and the server is asked meanwhile. Else,
   * and just after signing in (`signedIn`), once the server answered: that
   * vault, also when the server cannot be reached; the only vault on the
   * server when there is nothing else to choose; else the list.
   */
  const startOnServer = async (
    connection: Connection,
    last: VaultSummary | undefined,
    signedIn: boolean,
  ): Promise<VaultStart> => {
    const server = connection.server;
    const kept = last === undefined || signedIn ? undefined : await openOn(server, last);
    if (last !== undefined && (await kept?.vault.lastTree?.()) !== undefined && kept) {
      return { _tag: "Ready", ...kept, gone: goneLater(connection, last) };
    }
    const answer = await askServer(connection);
    if (answer._tag === "Trouble" && answer.trouble === "unreachable" && last !== undefined) {
      const opened = kept ?? (await openOn(server, last));
      return { _tag: "Ready", ...opened, gone: goneLater(connection, last) };
    }
    const vaults = answer._tag === "SignedIn" ? answer.vaults : [];
    const chosen = vaults.find((vault) => vault.id === last?.id);
    if (chosen !== undefined) {
      const opened = chosen.name === last?.name ? kept : undefined;
      return { _tag: "Ready", ...(opened ?? (await openOn(server, chosen))) };
    }
    const deleted = last === undefined ? undefined : await deletedElsewhere(last);
    if (deleted !== undefined) return { _tag: "Deleted", deleted };
    const list: VaultList = { ...(await local.list()), server: answer };
    const [only, ...others] = vaults;
    if (only !== undefined && others.length === 0 && list.folders.length === 0) {
      return { _tag: "Ready", ...(await openOnServer(server, only)) };
    }
    return { _tag: "List", list };
  };

  /** Every vault this device knows of: the folders, and the server's vaults. */
  const listAll = async (): Promise<VaultList> => {
    openNow = undefined;
    const connection = loadConnection();
    const folders = await local.list();
    return connection === undefined ? folders : { ...folders, server: await askServer(connection) };
  };

  let callback = options.callback;
  /**
   * Finishing the sign-in the page came back from, shared by every start:
   * React's StrictMode starts twice at once, and a code is exchanged once.
   */
  let signingIn: Promise<ServerVaults | undefined> | undefined;

  const signIn = async (address: string): AsyncResult<void, SignInFailed> => {
    const server = originOf(address);
    if (server === undefined) return err(new SignInFailed("invalidAddress"));
    const at = serverAt(server, serverFetch);
    const trouble = await at.compatibility();
    if (trouble !== undefined && trouble !== "signedOut") return err(new SignInFailed(trouble));
    const endpoints = await at.endpoints();
    if (endpoints._tag === "Err") return err(new SignInFailed("unreachable"));
    const verifier = randomString();
    const state = randomString();
    options.settings.write(
      SIGN_IN_KEY,
      JSON.stringify({ server, tokenEndpoint: endpoints.value.token, verifier, state }),
    );
    const url = new URL(endpoints.value.authorize);
    url.search = new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: "read write",
      state,
      code_challenge: await challengeOf(verifier),
      code_challenge_method: "S256",
      resource: server,
      [LANGUAGE_PARAMETER]: t.language(),
    }).toString();
    options.redirect(url.toString());
    return ok(undefined);
  };

  const signedInServer = (): Result<Connection, ServerRequestFailed> => {
    const connection = loadConnection();
    return connection === undefined
      ? err(new ServerRequestFailed("Not signed in to a Kushi server."))
      : ok(connection);
  };

  /** Tells the other tabs of this browser that it was signed out. */
  const signOuts = new BroadcastChannel(`kushi-sign-out ${cacheDatabase}`);
  signOuts.addEventListener("message", () => {
    if (!onLocalFolder) options.redirect("/");
  });

  /** The vaults on `at` this device keeps something of, with how many changes of each wait to be sent. */
  const vaultsKept = async (at: Connection): Promise<ReadonlyMap<string, number>> => {
    const last = loadLast();
    return new Map([
      ...(last?.kind === "server" ? [[last.vault.id, 0] as const] : []),
      ...(await serverCaches(cacheDatabase, at.server).vaults()),
    ]);
  };

  const signOut: ServerSignIn["signOut"] = async (told, forget) => {
    const connection = loadConnection();
    if (connection === undefined) {
      options.redirect("/");
      return ok(undefined);
    }
    // First the sign-in, without which no tab keeps anything more; it comes
    // back when what is kept cannot be deleted.
    saveConnection(undefined);
    // Before the notes and the changes waiting: refused, those are all still
    // there. Those then refused, or more changes waiting, the attachments and
    // the events are gone all the same, and kept again as they are seen.
    if (!(await clearAttachments(attachmentDatabase)) || !(await calendarEvents.clear())) {
      saveConnection(connection);
      return err(new SignOutFailed());
    }
    const cleared = await serverCaches(cacheDatabase, connection.server).clear(told);
    if (cleared._tag !== "Cleared") {
      saveConnection(connection);
      return err(cleared._tag === "MoreWaiting" ? new MoreUnsent() : new SignOutFailed());
    }
    signOuts.postMessage("signed out");
    const last = loadLast();
    if (last?.kind !== "local") saveLast({ kind: "none" });
    options.settings.write(SIGN_IN_KEY, undefined);
    options.settings.write(PUBLISHING_KEY, undefined);
    options.settings.write(TRASH_KEY, undefined);
    options.settings.write(CHANGE_HISTORY_KEY, undefined);
    const lastVault = last?.kind === "server" ? [last.vault.id] : [];
    for (const vault of new Set([...cleared.vaults, ...lastVault])) {
      // The folder keeps its `.kushi/local/`: picked again after signing in, it syncs on from there.
      await localCopies.forget(connection.server, vault);
      writeLocalCopyRecord(options.settings, connection.server, vault, undefined);
      writeOfflineAccess(options.settings, connection.server, vault, "opened");
    }
    await forget((await local.list()).folders.map((folder) => folder.name));
    await Promise.race([
      // The server takes this one also when a tab is trading it for a new one now.
      serverAt(connection.server, serverFetch).giveBack(
        connection.tokenEndpoint,
        connection.tokens.refresh,
        clientId,
      ),
      new Promise((resolve) => setTimeout(resolve, GIVE_BACK_LIMIT_MS)),
    ]);
    options.redirect("/");
    return ok(undefined);
  };

  const server: ServerSignIn = {
    suggestedAddress: options.appOrigin,
    signIn,
    choose: (vault) => {
      const connection = loadConnection();
      if (connection !== undefined) return openOnServer(connection.server, vault);
      // Signed out in another tab since the list was shown: the page starts again, and opens nothing.
      options.redirect("/");
      return new Promise(() => undefined);
    },
    create: async (name) => {
      const connection = signedInServer();
      if (connection._tag === "Err") return connection;
      const created = await serverAt(connection.value.server, serverFetch).createVault(
        await accessToken(),
        name,
      );
      if (created._tag === "Err") return err(new ServerRequestFailed(created.error));
      return ok(await openOnServer(connection.value.server, created.value));
    },
    contents: async (vault) => {
      const connection = signedInServer();
      if (connection._tag === "Err") return connection;
      const at = serverAt(connection.value.server, serverFetch);
      return mapError(
        await at.contents(await accessToken(), vault.id),
        (cause) => new ServerRequestFailed(cause),
      );
    },
    remove: async (vault) => {
      const connection = signedInServer();
      if (connection._tag === "Err") return connection;
      const at = serverAt(connection.value.server, serverFetch);
      const done = await at.deleteVault(await accessToken(), vault.id);
      // What is in the list now: when it was deleted, and by another device just before, maybe.
      await askServer(connection.value);
      if (done._tag === "Err" && !deletions.has(vault.id)) {
        return err(new ServerRequestFailed(done.error));
      }
      leave(vault.id);
      return ok(undefined);
    },
    restore: async (vault) => {
      const connection = signedInServer();
      if (connection._tag === "Err") return connection;
      const at = serverAt(connection.value.server, serverFetch);
      const done = await at.restoreVault(await accessToken(), vault.id);
      if (done._tag === "Ok") {
        const deletion = deletions.get(vault.id);
        if (deletion !== undefined) restored.set(vault.id, deletion.deletedAt);
        isNotDeleted(vault.id);
        return done;
      }
      // Another device may have restored it just before.
      const answer = await askServer(connection.value);
      const there =
        answer._tag === "SignedIn" ? answer.vaults.find(({ id }) => id === vault.id) : undefined;
      return there === undefined
        ? err(new ServerRequestFailed(done.error))
        : ok({ id: there.id, name: there.name });
    },
    deletedElsewhere,
    leave,
    canSyncToFolder: options.picker?.showDirectoryPicker !== undefined,
    setOfflineAccess: (vault, access) => {
      const connection = loadConnection();
      if (connection !== undefined) {
        writeOfflineAccess(options.settings, connection.server, vault.id, access);
      }
    },
    signOutEffects: async () => {
      const connection = loadConnection();
      if (connection === undefined) return { unsent: new Map(), folders: [] };
      const unsent = await vaultsKept(connection);
      const folders = [...unsent.keys()].flatMap((vault) => {
        const { localCopy } = localCopyOf(connection.server, vault);
        return localCopy === undefined ? [] : [localCopy.folder];
      });
      return { unsent, folders };
    },
    signOut,
  };

  return {
    start: async (): Promise<VaultStart> => {
      if (callback !== undefined) {
        signingIn = finishSignIn(callback);
        callback = undefined;
      }
      const failed = await signingIn;
      if (failed !== undefined)
        return { _tag: "List", list: { ...(await local.list()), server: failed } };
      const connection = loadConnection();
      const last = loadLast();
      if (connection !== undefined && last?.kind !== "local") {
        return startOnServer(
          connection,
          last?.kind === "server" ? last.vault : connection.vault,
          signingIn !== undefined,
        );
      }
      if (last?.kind === "none") return { _tag: "List", list: await local.list() };
      const started = await local.start();
      onLocalFolder = started._tag === "Ready";
      if (started._tag !== "List" || connection === undefined) return started;
      return { _tag: "List", list: { ...started.list, server: await askServer(connection) } };
    },
    list: listAll,
    open: async () => {
      const opened = await local.open();
      if (opened._tag === "Ok" && opened.value._tag === "Opened") {
        onLocalFolder = true;
        saveLast({ kind: "local" });
      }
      return opened;
    },
    openFolder: async (id) => {
      const opened = await local.openFolder(id);
      if (opened._tag === "Resumed") {
        onLocalFolder = true;
        saveLast({ kind: "local" });
      }
      return opened;
    },
    removeFolder: local.removeFolder,
    server,
  };
};
