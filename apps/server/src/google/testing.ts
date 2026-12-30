// A stand-in for Google in the server's tests: the endpoints Kushi calls,
// answering as Google's do. Everything in it is made up.
import { vi } from "vitest";
import { isRecord } from "@kushi/core/lib/record/index.ts";
import { SCOPES } from "./api.ts";

type Item = Record<string, unknown>;

/** How Google answers a call that fails. */
export type Failure = { readonly status: number; readonly body?: unknown } | "unreachable";

/** Google's answer to a refresh token it no longer takes. */
export const INVALID_GRANT: Failure = { status: 400, body: { error: "invalid_grant" } };
export const CLIENT_WRONG: Failure = { status: 401, body: { error: "invalid_client" } };
export const API_OFF: Failure = {
  status: 403,
  body: { error: { code: 403, errors: [{ reason: "accessNotConfigured" }] } },
};
export const SCOPE_GONE: Failure = {
  status: 403,
  body: { error: { code: 403, errors: [{ reason: "insufficientPermissions" }] } },
};
export const QUOTA: Failure = {
  status: 403,
  body: { error: { code: 403, errors: [{ reason: "rateLimitExceeded" }] } },
};

const CALENDARS: readonly Item[] = [
  {
    id: "family@group.example",
    summary: "Family",
    summaryOverride: "家人",
    backgroundColor: "#0B8043",
    accessRole: "reader",
  },
  {
    id: "me@example.com",
    summary: "me@example.com",
    backgroundColor: "#039BE5",
    accessRole: "owner",
    primary: true,
    selected: true,
  },
  {
    id: "holidays@group.example",
    summary: "假日",
    backgroundColor: "#8E24AA",
    accessRole: "reader",
    selected: true,
  },
];

export type Call = {
  readonly url: URL;
  readonly fields: URLSearchParams;
  readonly token: string | undefined;
};

/** Puts a Google in place of the network, until the test's mocks are restored. */
export const fakeGoogle = () => {
  const calls: Call[] = [];
  const refreshTokens: string[] = [];
  const accessTokens: string[] = [];
  let whenListed: (() => Promise<unknown>) | undefined;
  const google = {
    calls,
    calendars: [...CALENDARS],
    /** The events of a calendar, by its ID. */
    events: new Map<string, readonly Item[]>(),
    /** How many items of a list come at a time. */
    pageSize: 250,
    scope: SCOPES.join(" "),
    /** What fails, by `token`, `revoke`, `calendars`, or a calendar's ID. */
    failing: new Map<string, Failure>(),
    /** Access tokens that stopped working before their time. */
    stale: new Set<string>(),
    /** Goes first when the calendars are asked for. */
    get whenListed() {
      return whenListed;
    },
    set whenListed(next: (() => Promise<unknown>) | undefined) {
      whenListed = next;
    },
    /** What it gave, latest last. */
    refreshTokens,
    accessTokens,
    to: (part: string): Call[] => calls.filter(({ url }) => url.href.includes(part)),
  };

  // Whom each refresh token is of, while it works. Google revokes all that a
  // person allowed a project, whichever of the tokens it is told.
  const working = new Map<string, unknown>();
  const person = () => google.calendars.find((each) => each["primary"] === true)?.["id"];
  const revoke = (fields: URLSearchParams): Response => {
    const whose = working.get(fields.get("token") ?? "");
    if (whose === undefined) return Response.json({ error: "invalid_token" }, { status: 400 });
    for (const [each, of] of working) if (of === whose) working.delete(each);
    for (const access of accessTokens) google.stale.add(access);
    return Response.json({});
  };

  const token = (fields: URLSearchParams): Response => {
    const refreshing = fields.get("refresh_token");
    if (refreshing !== null && !working.has(refreshing)) {
      return Response.json({ error: "invalid_grant" }, { status: 400 });
    }
    const access = `access-${google.accessTokens.length + 1}`;
    google.accessTokens.push(access);
    const refresh = `refresh-secret-${google.refreshTokens.length + 1}`;
    const signsIn = fields.get("grant_type") === "authorization_code";
    if (signsIn) {
      google.refreshTokens.push(refresh);
      working.set(refresh, person());
    }
    return Response.json({
      access_token: access,
      expires_in: 3600,
      scope: google.scope,
      token_type: "Bearer",
      ...(signsIn ? { refresh_token: refresh } : {}),
    });
  };

  const list = (items: readonly Item[], query: URLSearchParams): Response => {
    const from = Number(query.get("pageToken") ?? 0);
    const next = from + google.pageSize;
    return Response.json({
      items: items.slice(from, next),
      ...(next < items.length ? { nextPageToken: String(next) } : {}),
    });
  };

  const answer = (part: string, make: () => Response): Response | Promise<Response> => {
    const failure = google.failing.get(part);
    if (failure === undefined) return make();
    if (failure === "unreachable") return Promise.reject(new TypeError("fetch failed"));
    return Response.json(failure.body ?? {}, { status: failure.status });
  };

  const original = globalThis.fetch;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (!url.hostname.endsWith("google.com") && !url.hostname.endsWith("googleapis.com")) {
      return original(input, init);
    }
    const authorization = new Headers(init?.headers).get("Authorization") ?? undefined;
    const fields = new URLSearchParams(typeof init?.body === "string" ? init.body : "");
    calls.push({ url, fields, token: authorization?.replace("Bearer ", "") });
    if (url.href === "https://oauth2.googleapis.com/token") {
      return answer("token", () => token(fields));
    }
    if (url.href === "https://oauth2.googleapis.com/revoke") {
      return answer("revoke", () => revoke(fields));
    }
    const used = authorization?.replace("Bearer ", "") ?? "";
    if (!google.accessTokens.includes(used) || google.stale.has(used)) {
      return Response.json({ error: { code: 401 } }, { status: 401 });
    }
    if (url.pathname === "/calendar/v3/users/me/calendarList") {
      await google.whenListed?.();
      return answer("calendars", () =>
        list(
          google.calendars.filter(
            ({ hidden }) => hidden !== true || url.searchParams.get("showHidden") === "true",
          ),
          url.searchParams,
        ),
      );
    }
    const id = /^\/calendar\/v3\/calendars\/([^/]+)\/events$/.exec(url.pathname)?.[1];
    if (id !== undefined) {
      const calendar = decodeURIComponent(id);
      return answer(calendar, () => list(google.events.get(calendar) ?? [], url.searchParams));
    }
    return new Response("Not found", { status: 404 });
  });
  return google;
};
export type FakeGoogle = ReturnType<typeof fakeGoogle>;

/** The address in the answer of `POST /auth/google/connect`. */
export const addressIn = async (response: Response): Promise<URL> => {
  const body: unknown = await response.json();
  return new URL(isRecord(body) ? String(body["url"]) : "");
};
