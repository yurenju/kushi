// The events (行程) of the days an app asks for: GET /api/events. Only an
// app of Kushi's own may, see `mayReadEvents`; what its owner has in Google
// Calendar is often about other people (ADR 0026).
import { type AsyncResult, ok } from "@kushi/core/lib/result/index.ts";
import { type Day, dayAway, isDay } from "@kushi/core/core/tasks/index.ts";
import { type EventsBody, EVENTS_MAX_DAYS } from "@kushi/core/sync/events-http.ts";
import type { CalendarEvent } from "@kushi/core/core/events/index.ts";
import { abilitiesOf, type Credential } from "../access/access.ts";
import { badRequest, refuse } from "../api/answers.ts";
import { accounts } from "../auth/session.ts";
import { logEvents } from "../diagnostics/request-log.ts";
import type { Env } from "../env.ts";
import { APP_CLIENT_PATH } from "../oauth/clients.ts";
import { reply } from "../reply.ts";
import { type Access, googleClient, type ReadError, readCalendars, readEvents } from "./api.ts";
import { withAccess } from "./linking.ts";

/**
 * A grant to a Kushi app, by the address of its client document: this
 * server's own app or one deployed elsewhere, which a person can connect to
 * any server. Integration keys and MCP clients have none there.
 */
const mayReadEvents = (credential: Credential): boolean => {
  const client = credential._tag === "Grant" ? (credential.auth.clientId ?? "") : "";
  return (
    URL.canParse(client) &&
    new URL(client).pathname === APP_CLIENT_PATH &&
    abilitiesOf(credential).includes("read")
  );
};

type On = Extract<EventsBody, { state: "on" }>;

/** The events of the calendars chosen; one that cannot be read leaves the others. */
const readChosen =
  (chosen: readonly string[], first: Day, last: Day) =>
  async (access: Access): AsyncResult<On, ReadError> => {
    const listed = await readCalendars(access);
    if (listed._tag === "Err") return listed;
    const calendars = listed.value.filter(({ id }) => chosen.includes(id));
    const reads = await Promise.all(
      calendars.map((calendar) => readEvents(access, calendar, first, last)),
    );
    const events: CalendarEvent[] = [];
    const unread: string[] = [];
    for (const [index, read] of reads.entries()) {
      if (read._tag === "Ok") events.push(...read.value);
      else if (read.error._tag === "AccessEnded") return read;
      else unread.push(calendars[index]?.id ?? "");
    }
    return ok({
      state: "on",
      calendars: calendars.map(({ id, name, color }) => ({ id, name, color })),
      events,
      unread,
    });
  };

const readDays = (url: URL): { first: Day; last: Day } | undefined => {
  const first = url.searchParams.get("first") ?? "";
  const last = url.searchParams.get("last") ?? "";
  if (!isDay(first) || !isDay(last) || last < first) return undefined;
  const limit = dayAway(first, EVENTS_MAX_DAYS - 1);
  return limit === undefined || last > limit ? undefined : { first, last };
};

/** Answers GET /api/events. */
export const eventsResponse = async (
  request: Request,
  env: Env,
  credential: Credential,
): Promise<Response> => {
  if (!mayReadEvents(credential)) return refuse(403, { error: "forbidden" });
  const days = readDays(new URL(request.url));
  if (days === undefined) {
    return badRequest(`Name the first and the last day, at most ${EVENTS_MAX_DAYS} days.`);
  }
  const { accountId } = credential;
  const client = googleClient(env);
  const link = client === undefined ? undefined : await accounts(env).googleLink(accountId);
  if (client === undefined || link === undefined) {
    logEvents(request, { google: "off" });
    return reply(200, { state: "off" } satisfies EventsBody);
  }
  const read = await withAccess(
    env,
    client,
    accountId,
    link,
    readChosen(link.calendars, days.first, days.last),
  );
  if (read._tag === "Ok") {
    const { events, unread, calendars } = read.value;
    logEvents(request, { google: unread.length > 0 ? "partial" : "ok", events: events.length });
    if (unread.length === 0 || unread.length < calendars.length) {
      await accounts(env).googleEventsRead(accountId, link.refreshToken);
    }
    return reply(200, read.value satisfies EventsBody);
  }
  if (read.error._tag === "LinkEnded") {
    logEvents(request, { google: "ended" });
    return reply(200, { state: "reconnect" } satisfies EventsBody);
  }
  logEvents(request, { google: "unavailable" });
  return reply(503, { error: "unavailable" });
};
