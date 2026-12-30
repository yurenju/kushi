// The events (行程) of Google Calendar over HTTP: what the server answers the
// app that asks for some days, and how the app reads it. No part of
// `ServerVault`: the events belong to the account, not to a vault (ADR 0026).
import type { CalendarEvent, EventCalendar, EventWhen } from "../core/events/index.ts";
import { type Day, isDay } from "../core/tasks/index.ts";
import { isRecord } from "../lib/record/index.ts";

/** Below the server's origin. GET, for the Kushi app alone. A server from before it answers 404. */
export const EVENTS_PATH = "/api/events";

/** The most days one request may ask for, both ends included. */
export const EVENTS_MAX_DAYS = 62;

/** The path that asks for the events on the days from `first` to `last`. */
export const eventsPath = (first: Day, last: Day): string =>
  `${EVENTS_PATH}?first=${first}&last=${last}`;

/**
 * What there is to show:
 *
 * - `off`: nothing is linked on this server, or it is not set up for it.
 * - `reconnect`: Google no longer accepts what was linked. The person has to
 *   link it again, and until then the events last read stay.
 * - `on`: the calendars chosen, and the events in them. `unread` has the IDs
 *   of those that could not be read this time.
 *
 * Failing to reach Google is none of these: the answer is then a 503.
 */
export type EventsBody =
  | { readonly state: "off" }
  | { readonly state: "reconnect" }
  | {
      readonly state: "on";
      readonly calendars: readonly EventCalendar[];
      readonly events: readonly CalendarEvent[];
      readonly unread: readonly string[];
    };

const COLOR = /^#[\da-f]{6}$/i;

/** A colour as Google gives it, or grey for anything else: it goes into styles. */
export const colorOf = (raw: unknown): string =>
  typeof raw === "string" && COLOR.test(raw) ? raw.toLowerCase() : "#8b8986";

const text = (raw: unknown): string | undefined =>
  typeof raw === "string" && raw !== "" ? raw : undefined;

const parseWhen = (raw: unknown): EventWhen | undefined => {
  if (!isRecord(raw)) return undefined;
  const { first, last, start, end } = raw;
  if (raw["_tag"] === "Days") {
    return typeof first === "string" && isDay(first) && typeof last === "string" && isDay(last)
      ? { _tag: "Days", first, last }
      : undefined;
  }
  return raw["_tag"] === "Times" && Number.isFinite(start) && Number.isFinite(end)
    ? { _tag: "Times", start: Number(start), end: Number(end) }
    : undefined;
};

/** An address that may be opened: Google's own, over HTTPS. */
export const eventLink = (raw: unknown): string | undefined =>
  typeof raw === "string" && /^https:\/\/(?:www|calendar)\.google\.com\//.test(raw)
    ? raw
    : undefined;

const parseEvent = (raw: unknown): CalendarEvent[] => {
  if (!isRecord(raw)) return [];
  const id = text(raw["id"]);
  const calendar = text(raw["calendar"]);
  const when = parseWhen(raw["when"]);
  if (id === undefined || calendar === undefined || when === undefined) return [];
  const title = text(raw["title"]);
  const location = text(raw["location"]);
  const description = text(raw["description"]);
  const link = eventLink(raw["link"]);
  return [
    {
      id,
      calendar,
      when,
      ...(title === undefined ? {} : { title }),
      ...(raw["busy"] === true ? { busy: true } : {}),
      ...(location === undefined ? {} : { location }),
      ...(description === undefined ? {} : { description }),
      ...(link === undefined ? {} : { link }),
    },
  ];
};

const parseCalendar = (raw: unknown): EventCalendar[] => {
  const id = isRecord(raw) ? text(raw["id"]) : undefined;
  return isRecord(raw) && id !== undefined
    ? [{ id, name: text(raw["name"]) ?? id, color: colorOf(raw["color"]) }]
    : [];
};

const list = (raw: unknown): readonly unknown[] => (Array.isArray(raw) ? raw : []);

/** Reads an `EventsBody`, from the server or from what this device kept; undefined when it is none. */
export const parseEventsBody = (raw: unknown): EventsBody | undefined => {
  if (!isRecord(raw)) return undefined;
  const { state } = raw;
  if (state === "off" || state === "reconnect") return { state };
  if (state !== "on") return undefined;
  return {
    state,
    calendars: list(raw["calendars"]).flatMap(parseCalendar),
    events: list(raw["events"]).flatMap(parseEvent),
    unread: list(raw["unread"]).filter((id) => typeof id === "string"),
  };
};
