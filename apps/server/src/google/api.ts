// Google's side of the events (行程): signing in with this server's own
// client, and reading calendars. Read only: the two scopes below allow
// nothing else. Nothing here logs, as every answer is someone's private life.
import {
  type AsyncResult,
  err,
  fromPromise,
  ok,
  type Result,
  tryCatch,
} from "@kushi/core/lib/result/index.ts";
import { isRecord } from "@kushi/core/lib/record/index.ts";
import {
  type CalendarEvent,
  type EventCalendar,
  type EventWhen,
  plainText,
} from "@kushi/core/core/events/index.ts";
import { type Day, dayAway, isDay } from "@kushi/core/core/tasks/index.ts";
import { colorOf, eventLink } from "@kushi/core/sync/events-http.ts";
import type { Env } from "../env.ts";

const AUTHORIZE = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN = "https://oauth2.googleapis.com/token";
const REVOKE = "https://oauth2.googleapis.com/revoke";
const CALENDAR = "https://www.googleapis.com/calendar/v3";

/** The calendars there are, and the events in them; to look, not to change. */
export const SCOPES = [
  "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
  "https://www.googleapis.com/auth/calendar.events.readonly",
] as const;

/** Where Google sends the person back to, below the server's origin; registered with the client. */
export const CALLBACK_PATH = "/auth/google/callback";

const TIMEOUT_MS = 10_000;

/** This server's own OAuth client at Google. */
export type GoogleClient = { readonly id: string; readonly secret: string };

/** The client the owner registered, or undefined when this server is not set up for Google Calendar. */
export const googleClient = (env: Env): GoogleClient | undefined => {
  const { GOOGLE_CLIENT_ID: id = "", GOOGLE_CLIENT_SECRET: secret = "" } = env;
  return id === "" || secret === "" ? undefined : { id, secret };
};

/** Google could not be reached, or cannot answer now: nothing is known to be wrong with the link. */
export class GoogleUnavailable {
  readonly _tag = "GoogleUnavailable";
}
/** Google takes neither the authorization nor what it gave any more: only linking again helps. */
export class GoogleRefused {
  readonly _tag = "GoogleRefused";
}
/** Google does not know the client, or its secret is another one: whoever set the server up has to fix it. */
export class ClientRefused {
  readonly _tag = "ClientRefused";
}
/** The access token no longer works; a new one may. */
export class AccessEnded {
  readonly _tag = "AccessEnded";
}
/** The Google Calendar API is not enabled in the project of the client. */
export class CalendarApiOff {
  readonly _tag = "CalendarApiOff";
}

type Answer = { readonly status: number; readonly body: Record<string, unknown> };

const ask = async (url: string, init: RequestInit): AsyncResult<Answer, GoogleUnavailable> => {
  const answered = await fromPromise(
    async () => {
      const response = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
      const text = await response.text();
      return { status: response.status, text };
    },
    () => new GoogleUnavailable(),
  );
  if (answered._tag === "Err") return answered;
  const { status, text } = answered.value;
  const parsed = tryCatch(
    (): unknown => JSON.parse(text),
    () => undefined,
  );
  return ok({ status, body: parsed._tag === "Ok" && isRecord(parsed.value) ? parsed.value : {} });
};

const post = (url: string, fields: Record<string, string>) =>
  ask(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields).toString(),
  });

const text = (raw: unknown): string | undefined =>
  typeof raw === "string" && raw !== "" ? raw : undefined;

// Signing in -------------------------------------------------------------

/** The address that asks the person to let this server read their calendars. */
export const authorizeUrl = (
  client: GoogleClient,
  origin: string,
  { state, challenge, language }: { state: string; challenge: string; language: string },
): string => {
  const query = new URLSearchParams({
    client_id: client.id,
    redirect_uri: `${origin}${CALLBACK_PATH}`,
    response_type: "code",
    scope: SCOPES.join(" "),
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    // Both, or Google gives a refresh token the first time only.
    access_type: "offline",
    prompt: "consent",
    hl: language,
  });
  return `${AUTHORIZE}?${query.toString()}`;
};

/** An access token, and until when it works, in milliseconds since the epoch. */
export type Access = { readonly token: string; readonly expiresAt: number };

/** The errors of the token endpoint that mean the authorization is gone. */
const GONE: readonly unknown[] = ["invalid_grant", "unauthorized_client"];
const CLIENT_WRONG: readonly unknown[] = ["invalid_client", "deleted_client"];

const tokenAnswer = async (
  fields: Record<string, string>,
): AsyncResult<
  { access: Access; body: Record<string, unknown> },
  GoogleUnavailable | GoogleRefused | ClientRefused
> => {
  const answered = await post(TOKEN, fields);
  if (answered._tag === "Err") return answered;
  const { status, body } = answered.value;
  if (status !== 200) {
    if (GONE.includes(body["error"])) return err(new GoogleRefused());
    return err(
      CLIENT_WRONG.includes(body["error"]) ? new ClientRefused() : new GoogleUnavailable(),
    );
  }
  const token = text(body["access_token"]);
  if (token === undefined) return err(new GoogleUnavailable());
  const seconds = Number(body["expires_in"] ?? 0);
  // A minute early, so that it does not end on the way.
  const expiresAt = Date.now() + ((Number.isFinite(seconds) ? seconds : 0) - 60) * 1000;
  return ok({ access: { token, expiresAt }, body });
};

/** What the person allowed: both scopes, or not all of them. */
export type Granted = {
  readonly access: Access;
  readonly refreshToken: string | undefined;
  readonly complete: boolean;
};

/** Trades the code Google sent the person back with. */
export const exchangeCode = async (
  client: GoogleClient,
  origin: string,
  code: string,
  verifier: string,
): AsyncResult<Granted, GoogleUnavailable | GoogleRefused | ClientRefused> => {
  const answered = await tokenAnswer({
    grant_type: "authorization_code",
    code,
    code_verifier: verifier,
    client_id: client.id,
    client_secret: client.secret,
    redirect_uri: `${origin}${CALLBACK_PATH}`,
  });
  if (answered._tag === "Err") return answered;
  const { access, body } = answered.value;
  const scopes = (text(body["scope"]) ?? "").split(" ");
  return ok({
    access,
    refreshToken: text(body["refresh_token"]),
    complete: SCOPES.every((scope) => scopes.includes(scope)),
  });
};

/** A new access token. */
export const refreshAccess = async (
  client: GoogleClient,
  refreshToken: string,
): AsyncResult<Access, GoogleUnavailable | GoogleRefused | ClientRefused> => {
  const answered = await tokenAnswer({
    grant_type: "refresh_token",
    refresh_token: refreshToken,
    client_id: client.id,
    client_secret: client.secret,
  });
  return answered._tag === "Err" ? answered : ok(answered.value.access);
};

/** Has Google forget the authorization behind `token`; false when it could not be asked to. */
export const revokeAuthorization = async (token: string): Promise<boolean> => {
  const answered = await post(REVOKE, { token });
  if (answered._tag === "Err") return false;
  // One that no longer works has nothing left to revoke.
  return answered.value.status === 200 || answered.value.body["error"] === "invalid_token";
};

// Reading ----------------------------------------------------------------

export type ReadError = GoogleUnavailable | GoogleRefused | AccessEnded | CalendarApiOff;

/** Why Google says no: a word it has for programs, in one of two places. */
const reasonsOf = (body: Record<string, unknown>): readonly unknown[] => {
  const error = isRecord(body["error"]) ? body["error"] : {};
  return [error["errors"], error["details"]].flatMap((each) =>
    Array.isArray(each) ? each.filter(isRecord).map(({ reason }) => reason) : [],
  );
};

const refusal = ({ status, body }: Answer): ReadError => {
  if (status === 401) return new AccessEnded();
  const reasons = reasonsOf(body);
  if (status === 403) {
    if (reasons.includes("accessNotConfigured") || reasons.includes("SERVICE_DISABLED")) {
      return new CalendarApiOff();
    }
    if (
      reasons.includes("insufficientPermissions") ||
      reasons.includes("ACCESS_TOKEN_SCOPE_INSUFFICIENT")
    ) {
      return new GoogleRefused();
    }
  }
  return new GoogleUnavailable();
};

/** Every item of a list Google gives in pages. */
const readAll = async (
  access: Access,
  path: string,
  query: Record<string, string>,
): AsyncResult<Record<string, unknown>[], ReadError> => {
  const items: Record<string, unknown>[] = [];
  let page: string | undefined;
  do {
    const search = new URLSearchParams({
      ...query,
      ...(page === undefined ? {} : { pageToken: page }),
    });
    const answered = await ask(`${CALENDAR}${path}?${search.toString()}`, {
      headers: { Authorization: `Bearer ${access.token}` },
    });
    if (answered._tag === "Err") return answered;
    if (answered.value.status !== 200) return err(refusal(answered.value));
    const { body } = answered.value;
    if (Array.isArray(body["items"])) items.push(...body["items"].filter(isRecord));
    page = text(body["nextPageToken"]);
  } while (page !== undefined);
  return ok(items);
};

/** A calendar (日曆) of the Google account: its own, one shared with it, or one it subscribes to. */
export type ListedCalendar = EventCalendar & {
  /** The account's own first calendar, whose ID is the account's address. */
  readonly primary: boolean;
  /** Whether it is ticked in Google Calendar. */
  readonly selected: boolean;
  /** `reader` and `freeBusyReader` see less than the owner does. */
  readonly role: string;
};

/** The calendars of the account, its own first. */
export const readCalendars = async (
  access: Access,
): AsyncResult<readonly ListedCalendar[], ReadError> => {
  const read = await readAll(access, "/users/me/calendarList", {
    maxResults: "250",
    // Those hidden in Google Calendar's own list too: here the person chooses again.
    showHidden: "true",
    fields:
      "nextPageToken,items(id,summary,summaryOverride,backgroundColor,primary,selected,accessRole)",
  });
  if (read._tag === "Err") return read;
  const calendars = read.value.flatMap((item): ListedCalendar[] => {
    const id = text(item["id"]);
    if (id === undefined) return [];
    return [
      {
        id,
        name: text(item["summaryOverride"]) ?? text(item["summary"]) ?? id,
        color: colorOf(item["backgroundColor"]),
        primary: item["primary"] === true,
        selected: item["selected"] === true,
        role: text(item["accessRole"]) ?? "",
      },
    ];
  });
  return ok(calendars.toSorted((a, b) => Number(b.primary) - Number(a.primary)));
};

const whenOf = (start: unknown, end: unknown): EventWhen | undefined => {
  if (!isRecord(start) || !isRecord(end)) return undefined;
  const first = text(start["date"]);
  const after = text(end["date"]);
  if (first !== undefined && after !== undefined) {
    if (!isDay(first) || !isDay(after)) return undefined;
    // Google's last day is the one after it.
    const last = dayAway(after, -1) ?? first;
    return { _tag: "Days", first, last: last < first ? first : last };
  }
  const from = Date.parse(text(start["dateTime"]) ?? "");
  const to = Date.parse(text(end["dateTime"]) ?? "");
  return Number.isNaN(from) || Number.isNaN(to)
    ? undefined
    : { _tag: "Times", start: from, end: to };
};

/**
 * Whether the person said no to it. `self` is whose calendar it is in, which
 * is the person only in their own: another's has what that one declined.
 */
const declined = (calendar: ListedCalendar, attendees: unknown): boolean =>
  calendar.primary &&
  Array.isArray(attendees) &&
  attendees
    .filter(isRecord)
    .some((each) => each["self"] === true && each["responseStatus"] === "declined");

const eventOf = (calendar: ListedCalendar, item: Record<string, unknown>): CalendarEvent[] => {
  const id = text(item["id"]);
  const when = whenOf(item["start"], item["end"]);
  if (
    id === undefined ||
    when === undefined ||
    item["status"] === "cancelled" ||
    item["eventType"] === "workingLocation" ||
    declined(calendar, item["attendees"])
  ) {
    return [];
  }
  const title = text(item["summary"]);
  const location = text(item["location"]);
  const description = plainText(text(item["description"]) ?? "");
  const link = eventLink(item["htmlLink"]);
  const hidden =
    calendar.role === "freeBusyReader" ||
    (calendar.role === "reader" && item["visibility"] === "private");
  return [
    {
      id,
      calendar: calendar.id,
      when,
      ...(title === undefined ? (hidden ? { busy: true } : {}) : { title }),
      ...(location === undefined ? {} : { location }),
      ...(description === "" ? {} : { description }),
      ...(link === undefined ? {} : { link }),
    },
  ];
};

/**
 * The events of `calendar` on the days from `first` to `last`, wherever the
 * device that asks is: a day more on either side, as its days may begin up to
 * 14 hours before those of UTC, or 12 after.
 */
export const readEvents = async (
  access: Access,
  calendar: ListedCalendar,
  first: Day,
  last: Day,
): AsyncResult<readonly CalendarEvent[], ReadError> => {
  const read: Result<Record<string, unknown>[], ReadError> = await readAll(
    access,
    `/calendars/${encodeURIComponent(calendar.id)}/events`,
    {
      singleEvents: "true",
      orderBy: "startTime",
      timeMin: `${dayAway(first, -1) ?? first}T00:00:00Z`,
      timeMax: `${dayAway(last, 2) ?? last}T00:00:00Z`,
      maxResults: "2500",
      // Of those invited, only the person: enough to know whether they said no.
      maxAttendees: "1",
      fields:
        "nextPageToken,items(id,status,summary,visibility,eventType,htmlLink,location,description,start,end,attendees(self,responseStatus))",
    },
  );
  return read._tag === "Err" ? read : ok(read.value.flatMap((item) => eventOf(calendar, item)));
};
