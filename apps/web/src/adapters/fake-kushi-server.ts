// A Kushi server for the app's tests: its OAuth endpoints, its list of
// vaults and the vaults themselves, in memory. It checks what a real server
// checks of a sign-in (the PKCE verifier, the client, the redirect URI), so
// a test that signs in proves the app sends what a server needs.
import { browserOnSystem, deviceNameOf } from "@kushi/core/sync/device-name.ts";
import { type NotePath, parseNotePath } from "@kushi/core/core/vault/index.ts";
import { err, panic, type Result } from "@kushi/core/lib/result/index.ts";
import { isRecord } from "@kushi/core/lib/record/index.ts";
import {
  parsePathKey,
  parseSentEvents,
  type SentEvent,
} from "@kushi/core/sync/diagnostics/index.ts";
import { EVENTS_PATH, type EventsBody } from "@kushi/core/sync/events-http.ts";
import type { Deletion, VaultContents } from "@kushi/core/sync/server-vaults.ts";
import type { HttpResponse } from "@kushi/core/sync/http-server-vault.ts";
import {
  API_VERSION,
  createMemoryServerVault,
  Forbidden,
  IncompatibleApiVersion,
  type MemoryServerSeed,
  type MemoryServerVault,
  ServerFailed,
  ServerUnreachable,
  type SizeLimits,
  Unauthenticated,
} from "@kushi/core/sync/index.ts";
import type { FakePublishing } from "@kushi/core/workflows/publishing/fake-publishing.ts";
import type { AbortableFetch } from "./publishing-source.ts";
import type { OpenServerVault } from "./kushi-server-source.ts";

const response = (status: number, body: unknown): HttpResponse => ({
  status,
  headers: { get: () => null },
  arrayBuffer: async () => new TextEncoder().encode(JSON.stringify(body)).buffer,
  json: async () => body,
});

const base64Url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");

const s256 = async (verifier: string): Promise<string> =>
  base64Url(
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))),
  );

type Issued = {
  readonly challenge: string;
  readonly clientId: string;
  readonly redirectUri: string;
  readonly resource: string;
};

/** The key for path tokens (路徑代號) of every vault on the fake server. */
export const FAKE_PATH_KEY = parsePathKey("5e".repeat(32)) ?? panic("64 hex digits are a path key");

export type FakeKushiServer = ReturnType<typeof fakeKushiServer>;

/**
 * A Kushi server at `origin` holding `vaults` (seeds by vault name),
 * speaking protocol version `apiVersion`. Its tokens last an hour.
 */
export const fakeKushiServer = (options: {
  readonly origin?: string;
  readonly apiVersion?: number;
  readonly vaults: Readonly<Record<string, MemoryServerSeed>>;
  /** The size limits its vaults hold uploads to; every deployment's by default. */
  readonly limits?: SizeLimits;
  /** Whether it is from before the Diagnostic Log (診斷紀錄): it has no routes for it. */
  readonly withoutDiagnostics?: boolean;
}) => {
  const origin = options.origin ?? "https://kushi.test";
  const vaults = new Map<string, { name: string; vault: MemoryServerVault }>();
  /** The vaults deleted, with when and on which device; `purged` has those deleted for good. */
  const deleted = new Map<string, Deletion & { name: string; vault: MemoryServerVault }>();
  const purged = new Set<string>();
  let made = 0;
  const addVault = (name: string, seed: MemoryServerSeed) => {
    made += 1;
    const id = `vault-${made}`;
    vaults.set(id, {
      name,
      vault: createMemoryServerVault(
        seed,
        options.limits === undefined ? {} : { limits: options.limits },
      ),
    });
    return { id, name };
  };
  for (const [name, seed] of Object.entries(options.vaults)) addVault(name, seed);

  const codes = new Map<string, Issued>();
  const accessTokens = new Set<string>();
  const refreshTokens = new Set<string>();
  /** Every file read from a vault, by path, oldest first. */
  const reads: NotePath[] = [];
  /** The paths of each batch read, oldest first. */
  const batchReads: (readonly NotePath[])[] = [];
  /** Whether the server cannot be reached, as when the device is offline. */
  let offline = false;
  /** Whether it is from before vaults could be deleted. */
  let withoutDeleting = false;
  /** Whether it is from before the trash had a page. */
  let withoutTrashPage = false;
  let withoutChangeHistory = false;
  let apiVersion = options.apiVersion ?? API_VERSION;
  /** What waits for the server to answer again, while it holds every answer; undefined: it answers. */
  let unanswered: ((lost: boolean) => void)[] | undefined;
  /** Waits for a hold to end: whether the request was lost in it. Only for while there is one, as a wait for nothing changes the order things happen in. */
  const lostInHold = () => new Promise<boolean>((resolve) => unanswered?.push(resolve));
  const endHold = (lost: boolean) => {
    const waiting = unanswered ?? [];
    unanswered = undefined;
    for (const end of waiting) end(lost);
  };
  /** Whether its token endpoint errs (5xx), as when its database does. */
  let failsTokens = false;
  /** How often an app asked to have its tokens refreshed. */
  let refreshesAsked = 0;
  /** How many more files the server creates before it holds creates; undefined: no limit. */
  let createsLeft: number | undefined;
  /** The paths whose creates the server fails, as when it errs (5xx) on one file. */
  const failingCreates = new Set<string>();
  /** The creates held, each going through when let go. */
  let held: (() => void)[] = [];
  /** What happens once the next deletion of a file is asked for, before it is done. */
  let actBeforeDelete: (() => Promise<unknown>) | undefined;
  /** Each batch of diagnostic events devices sent: the vault's ID, and the events as sent. */
  const eventBatches: { readonly vault: string; readonly events: readonly SentEvent[] }[] = [];
  /** The bodies of those batches, as they came. */
  const eventBodies: string[] = [];
  /** How often the Diagnostic Log's routes were asked for. */
  let diagnosticsAsked = 0;
  /** What it answers for the events (行程) of some days; undefined: it is from before there were any. */
  let givesEvents: ((first: string, last: string) => EventsBody | "failed") | undefined;
  /** The days whose events were asked for, oldest first, as `2026-12-20 2026-12-26`. */
  const eventsAsked: string[] = [];
  /** What it says a vault has in it, in place of what is counted. */
  let contents: Partial<VaultContents> = {};
  /** What it does for publishing (發布); undefined: it is from before that. */
  let publishes: FakePublishing | undefined;
  let issued = 0;

  const newTokens = () => {
    issued += 1;
    const access = `access-${issued}`;
    const refresh = `refresh-${issued}`;
    accessTokens.add(access);
    refreshTokens.add(refresh);
    return { access_token: access, refresh_token: refresh, expires_in: 3600, token_type: "bearer" };
  };

  const signedIn = (headers: Record<string, string>) =>
    accessTokens.has((headers["Authorization"] ?? "").replace(/^Bearer /, ""));

  const token = async (body: string): Promise<HttpResponse> => {
    const form = new URLSearchParams(body);
    const givenBack = form.get("token");
    if (givenBack !== null && !form.has("grant_type")) {
      // As the real one: whether or not it knows the token, the answer is the same.
      if (refreshTokens.delete(givenBack)) {
        accessTokens.delete(givenBack.replace("refresh", "access"));
      }
      return response(200, undefined);
    }
    if (form.get("grant_type") === "refresh_token") {
      refreshesAsked += 1;
      if (failsTokens) return response(503, { error: "unavailable" });
      const refresh = form.get("refresh_token") ?? "";
      if (!refreshTokens.delete(refresh)) return response(400, { error: "invalid_grant" });
      return response(200, newTokens());
    }
    const issuedFor = codes.get(form.get("code") ?? "");
    codes.delete(form.get("code") ?? "");
    if (
      issuedFor === undefined ||
      issuedFor.clientId !== form.get("client_id") ||
      issuedFor.redirectUri !== form.get("redirect_uri") ||
      issuedFor.resource !== form.get("resource") ||
      issuedFor.challenge !== (await s256(form.get("code_verifier") ?? ""))
    ) {
      return response(400, { error: "invalid_grant" });
    }
    return response(200, newTokens());
  };

  /** Deletes the vault `id`, as `by` did. */
  const deleteVault = (id: string, by: string, at = new Date()) => {
    const found = vaults.get(id);
    if (found === undefined) return false;
    vaults.delete(id);
    deleted.set(id, { ...found, deletedAt: at.getTime(), by });
    return true;
  };

  /** Restores the vault `id`, under another name where its own is taken; undefined when it is not deleted. */
  const restoreVault = (id: string) => {
    const found = deleted.get(id);
    if (found === undefined) return undefined;
    deleted.delete(id);
    const taken = new Set([...vaults.values()].map(({ name }) => name));
    let name = found.name;
    for (let count = 2; taken.has(name); count += 1) name = `${found.name} ${count}`;
    vaults.set(id, { name, vault: found.vault });
    return { id, name };
  };

  /** What is asked of a vault as a whole. */
  const wholeVault = async (asked: string, id: string): Promise<HttpResponse> => {
    const gone = deleted.get(id);
    const forbidden = () =>
      response(403, {
        error: "forbidden",
        ...(gone === undefined ? {} : { deleted: { deletedAt: gone.deletedAt, by: gone.by } }),
      });
    if (asked === "DELETE") {
      return deleteVault(id, "This device") ? response(204, undefined) : forbidden();
    }
    if (asked === "POST/restore") {
      const vault = restoreVault(id);
      return vault === undefined ? response(404, { error: "not_found" }) : response(200, vault);
    }
    const inner = vaults.get(id)?.vault;
    if (asked !== "GET/contents") return response(405, { error: "method_not_allowed" });
    if (inner === undefined) return forbidden();
    const listed = await inner.list();
    const files = (listed._tag === "Ok" ? listed.value.entries : []).filter(
      ({ kind, path }) => kind === "file" && !path.startsWith("."),
    );
    const notes = files.filter(({ path }) => path.endsWith(".md")).length;
    return response(200, {
      notes,
      otherFiles: files.length - notes,
      tasks: 0,
      published: 0,
      ...contents,
    });
  };

  const fetch: AbortableFetch = async (url, init) => {
    // As the browser's fetch does with no network: the promise rejects.
    if ((unanswered !== undefined && (await lostInHold())) || offline)
      return Promise.reject(new TypeError("Failed to fetch"));
    if (!url.startsWith(origin)) return panic(`The fake server is at ${origin}, not ${url}`);
    const path = url.slice(origin.length);
    const route = `${init.method} ${path}`;
    if (route === "GET /.well-known/kushi") {
      return response(200, { apiVersion });
    }
    if (route === "GET /.well-known/oauth-authorization-server") {
      return response(200, {
        issuer: origin,
        authorization_endpoint: `${origin}/authorize`,
        token_endpoint: `${origin}/oauth/token`,
      });
    }
    if (route === "POST /oauth/token") {
      return token(typeof init.body === "string" ? init.body : "");
    }
    if (path === "/api/vaults") {
      if (!signedIn(init.headers)) return response(401, { error: "invalid_token" });
      if (init.method === "GET") {
        return response(200, {
          vaults: [...vaults].map(([id, { name }]) => ({ id, name })),
          ...(withoutDeleting
            ? {}
            : {
                deleted: [...deleted].map(([id, { name, deletedAt, by }]) => ({
                  id,
                  name,
                  deletedAt,
                  by,
                })),
                purged: [...purged],
                ...(withoutTrashPage ? {} : { trashPage: true }),
                ...(withoutChangeHistory ? {} : { changeHistory: true }),
              }),
        });
      }
      const name: unknown = JSON.parse(typeof init.body === "string" ? init.body : "{}");
      return response(
        201,
        addVault(
          typeof name === "object" &&
            name !== null &&
            "name" in name &&
            typeof name.name === "string"
            ? name.name
            : "",
          { files: {} },
        ),
      );
    }
    const { pathname, searchParams } = new URL(url);
    if (pathname === EVENTS_PATH && givesEvents !== undefined) {
      if (!signedIn(init.headers)) return response(401, { error: "invalid_token" });
      const [first, last] = [searchParams.get("first") ?? "", searchParams.get("last") ?? ""];
      eventsAsked.push(`${first} ${last}`);
      const body = givesEvents(first, last);
      return body === "failed" ? response(503, { error: "unavailable" }) : response(200, body);
    }
    const whole = /^\/api\/vaults\/([^/]+?)(\/restore|\/contents)?$/.exec(pathname);
    if (whole?.[1] !== undefined && !withoutDeleting) {
      if (!signedIn(init.headers)) return response(401, { error: "invalid_token" });
      return wholeVault(`${init.method}${whole[2] ?? ""}`, whole[1]);
    }
    const publishing = /^\/api\/vaults\/([^/]+)\/(publishing|github-token|publish|unpublish)$/.exec(
      pathname,
    );
    if (publishing !== null && publishes !== undefined) {
      if (!signedIn(init.headers)) return response(401, { error: "invalid_token" });
      const done = await publishes.answer(
        `${init.method} ${searchParams.has("inside") ? "inside" : (publishing[2] ?? "")}`,
        vaults.get(publishing[1] ?? "")?.vault ?? panic("no such vault"),
        parseNotePath(searchParams.get("path") ?? "x.md"),
        JSON.parse(typeof init.body === "string" ? init.body : "{}"),
        init.signal,
      );
      if (typeof done === "string") {
        const isLost = done === "lost" || done === "unheard";
        return response(isLost ? 502 : 422, { error: "not_published", problem: done });
      }
      if ("problem" in done) return response(409, { error: "not_published", ...done });
      return response(200, done);
    }
    const diagnostics = /^\/api\/vaults\/([^/]+)\/(path-key|diagnostics)$/.exec(path);
    if (diagnostics?.[1] !== undefined) {
      diagnosticsAsked += 1;
      if (options.withoutDiagnostics === true) return response(404, { error: "no_such_route" });
      if (!signedIn(init.headers)) return response(401, { error: "invalid_token" });
      if (diagnostics[2] === "path-key") return response(200, { key: FAKE_PATH_KEY });
      const text = typeof init.body === "string" ? init.body : "{}";
      const body: unknown = JSON.parse(text);
      const events = isRecord(body) && Array.isArray(body["events"]) ? body["events"] : [];
      eventBodies.push(text);
      eventBatches.push({ vault: diagnostics[1], events: parseSentEvents(events) });
      return response(204, undefined);
    }
    return response(404, { error: "no_such_route" });
  };

  /** The vault named `name`, to change it as another device would. */
  const vault = (name: string): MemoryServerVault =>
    [...vaults.values()].find((entry) => entry.name === name)?.vault ??
    panic(`The fake server has no vault named ${name}`);

  /**
   * Opens a vault as the app would over HTTP: each request is refused
   * without a token the server gave and still accepts, and each file read
   * is recorded.
   */
  const openVault: OpenServerVault = ({ vault: id, accessToken }) => {
    // One deleted meanwhile is refused below, with when it was deleted.
    const inner =
      (vaults.get(id) ?? deleted.get(id))?.vault ?? createMemoryServerVault({ files: {} });
    const guarded =
      <A extends unknown[], T>(
        call: (...args: A) => Promise<T>,
      ): ((
        ...args: A
      ) => Promise<
        T | Result<never, Unauthenticated | ServerUnreachable | Forbidden | IncompatibleApiVersion>
      >) =>
      async (...args) => {
        const given = await accessToken();
        if ((unanswered !== undefined && (await lostInHold())) || offline)
          return err(new ServerUnreachable("offline"));
        if (apiVersion !== API_VERSION) {
          return err(new IncompatibleApiVersion(apiVersion, API_VERSION));
        }
        if (!accessTokens.has(given)) return err(new Unauthenticated());
        if (vaults.has(id)) return call(...args);
        const gone = deleted.get(id);
        return err(new Forbidden(gone && { deletedAt: gone.deletedAt, by: gone.by ?? "" }));
      };
    return {
      apiVersion: guarded(inner.apiVersion),
      list: guarded(inner.list),
      changesSince: guarded(inner.changesSince),
      subscribe: guarded(inner.subscribe),
      read: guarded(async (path: NotePath) => {
        reads.push(path);
        return inner.read(path);
      }),
      thumbnail: guarded(inner.thumbnail),
      readMany: guarded(async (paths: readonly NotePath[]) => {
        batchReads.push(paths);
        return inner.readMany(paths);
      }),
      mayLinkTo: guarded(inner.mayLinkTo),
      write: guarded(inner.write),
      create: guarded(async (...args: Parameters<typeof inner.create>) => {
        if (createsLeft === 0) await new Promise<void>((resolve) => held.push(resolve));
        else if (createsLeft !== undefined) createsLeft -= 1;
        if (failingCreates.has(args[0])) return err(new ServerFailed(500));
        return inner.create(...args);
      }),
      createFolder: guarded(inner.createFolder),
      deleteFile: guarded(async (...args: Parameters<typeof inner.deleteFile>) => {
        const act = actBeforeDelete;
        actBeforeDelete = undefined;
        await act?.();
        return inner.deleteFile(...args);
      }),
      deleteFolder: guarded(inner.deleteFolder),
      move: guarded(inner.move),
      search: guarded(inner.search),
      history: guarded(inner.history),
      readVersion: guarded(inner.readVersion),
      restoreVersion: guarded(inner.restoreVersion),
      trash: guarded(inner.trash),
      readTrashed: guarded(inner.readTrashed),
      restoreTrashed: guarded(inner.restoreTrashed),
      activity: guarded(inner.activity),
      report: guarded(inner.report),
    };
  };

  return {
    origin,
    fetch,
    openVault,
    vault,
    /** The diagnostic events (診斷紀錄) devices sent, oldest first, with what they were sent in. */
    diagnostics: () => ({
      batches: [...eventBatches],
      events: eventBatches.flatMap(({ events }) => events),
      bodies: [...eventBodies],
      asked: diagnosticsAsked,
    }),
    /** From now on it answers this for the events (行程) of the days from `first` to `last`. */
    giveEvents: (give: (first: string, last: string) => EventsBody | "failed") => {
      givesEvents = give;
    },
    /** From now on it has publishing (發布), done by `publishing`. */
    givePublishing: (publishing: FakePublishing | undefined) => {
      publishes = publishing;
    },
    /** The days whose events the app has asked for, oldest first, as `2026-12-20 2026-12-26`. */
    eventsAsked: (): readonly string[] => [...eventsAsked],
    /** The paths of the files the app has read, oldest first. */
    reads: (): readonly string[] => [...reads],
    /** The paths of each batch read the app has made, oldest first. */
    batchReads: (): readonly (readonly string[])[] => [...batchReads],
    /** The server can no longer be reached (true), or can again (false). */
    setOffline: (on: boolean) => {
      offline = on;
    },
    /** From now on every request waits, answered by nobody, until `answerAgain`. */
    holdAnswers: () => {
      unanswered = [];
    },
    /** How many requests are held. */
    heldAnswers: (): number => unanswered?.length ?? 0,
    /** It is replaced by one that speaks protocol version `version`. */
    setApiVersion: (version: number) => {
      apiVersion = version;
    },
    /** The requests held are answered, and those after them as usual. */
    answerAgain: () => endHold(false),
    /** The requests held fail without having reached it, as when their page is closed; those after them are answered. */
    dropAnswers: () => endHold(true),
    /** The vault named `name` is deleted, or taken out of this account's reach. */
    removeVault: (name: string) => {
      for (const [id, entry] of vaults) if (entry.name === name) vaults.delete(id);
    },
    /** Another device deletes the vault named `name`, which can be restored: now, or `at`. */
    deleteVault: (name: string, { at }: { readonly at?: Date } = {}) => {
      for (const [id, entry] of vaults) {
        if (entry.name === name)
          deleteVault(
            id,
            deviceNameOf("Kushi", browserOnSystem({ browser: "Chrome", system: "Windows" })),
            at,
          );
      }
    },
    /** Another device restores the deleted vault named `name`. */
    restoreVault: (name: string) => {
      for (const [id, entry] of deleted) if (entry.name === name) restoreVault(id);
    },
    /** 30 days pass: the vaults deleted are deleted for good. */
    purgeVaults: () => {
      for (const id of deleted.keys()) purged.add(id);
      deleted.clear();
    },
    /** The names of its vaults, and of those deleted. */
    vaultNames: () => ({
      there: [...vaults.values()].map(({ name }) => name),
      deleted: [...deleted.values()].map(({ name }) => name),
    }),
    /** From now on it says this of what a vault has in it, in place of what it counts. */
    setContents: (given: Partial<VaultContents>) => {
      contents = given;
    },
    /** It is from before vaults could be deleted. */
    setWithoutDeleting: () => {
      withoutDeleting = true;
    },
    /** It is from before versions said who made them. */
    setWithoutChangeHistory: () => {
      withoutChangeHistory = true;
    },
    /** It is from before the trash had a page. */
    setWithoutTrashPage: () => {
      withoutTrashPage = true;
    },
    /** The server errs (5xx) whenever it is asked to refresh a token (true), or no more (false). */
    failTokens: (on: boolean) => {
      failsTokens = on;
    },
    /** How often the app asked to have its tokens refreshed. */
    refreshesAsked: (): number => refreshesAsked,
    /**
     * The server creates `count` more files, then holds every create
     * unanswered, so a test can catch an import halfway.
     */
    holdCreatesAfter: (count: number) => {
      createsLeft = count;
    },
    /** How many creates the server is holding unanswered now. */
    heldCreates: (): number => held.length,
    /** The server errs on every create of `path`, as a 500 would, and answers the rest. */
    failCreatesOf: (path: string) => {
      failingCreates.add(path);
    },
    /** Creates are answered again, the held ones first. */
    releaseCreates: () => {
      createsLeft = undefined;
      for (const release of held.splice(0)) release();
    },
    /** Creates are answered again; the held ones never are, as requests cut off when a tab closes. */
    dropHeldCreates: () => {
      createsLeft = undefined;
      held = [];
    },
    /**
     * Has `act` done once the app next asks to delete a file, before the
     * server looks at it: another device getting there first.
     */
    beforeNextDelete: (act: () => Promise<unknown>) => {
      actBeforeDelete = act;
    },
    /**
     * The person approves the sign-in the app sent the browser to at
     * `authorizeUrl`: the query the server sends the browser back with.
     */
    approve: (authorizeUrl: string): string => {
      const url = new URL(authorizeUrl);
      const params = url.searchParams;
      if (url.origin + url.pathname !== `${origin}/authorize`) {
        return panic(`Not this server's sign-in page: ${authorizeUrl}`);
      }
      if (params.get("code_challenge_method") !== "S256") return panic("PKCE must use S256");
      const code = `code-${codes.size + 1}-${Math.random()}`;
      codes.set(code, {
        challenge: params.get("code_challenge") ?? "",
        clientId: params.get("client_id") ?? "",
        redirectUri: params.get("redirect_uri") ?? "",
        resource: params.get("resource") ?? "",
      });
      return `?${new URLSearchParams({ code, state: params.get("state") ?? "" }).toString()}`;
    },
    /** Every access token given so far expires; refresh tokens still work. */
    expireAccessTokens: () => accessTokens.clear(),
    /** How many devices are signed in: the refresh tokens that work. */
    signedInDevices: (): number => refreshTokens.size,
    /** Takes back every token, as revoking the app's access would. */
    revokeAll: () => {
      accessTokens.clear();
      refreshTokens.clear();
    },
  };
};
