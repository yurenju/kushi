// The events (行程) this device keeps: those last read, of the days they were
// read of, so that they show at once and offline (ADR 0026). What became of
// the link takes them away: a calendar no longer chosen, or none linked.
import { type CalendarEvent, daysOfEvent, type EventCalendar } from "../core/events/index.ts";
import { type Day, dayAway, isDay } from "../core/tasks/index.ts";
import { isRecord } from "../lib/record/index.ts";
import { type EventsBody, parseEventsBody } from "./events-http.ts";

/** Days in a row, both ends included. */
export type DayRange = { readonly first: Day; readonly last: Day };

export type KeptEvents = {
  /** The calendars chosen, as last read. */
  readonly calendars: readonly EventCalendar[];
  /** Each once, whatever days it is on. */
  readonly events: readonly CalendarEvent[];
  /** When each day was last read, in milliseconds; not there for a day never read. */
  readonly readAt: ReadonlyMap<Day, number>;
  /** Whether Google no longer accepts what was linked: these stay as they are until it is linked again. */
  readonly ended: boolean;
};

export const NO_EVENTS: KeptEvents = {
  calendars: [],
  events: [],
  readAt: new Map(),
  ended: false,
};

/** How many days are kept, about a year: those read longest ago go. */
const MOST_DAYS = 400;

const daysIn = ({ first, last }: DayRange): readonly Day[] => {
  const days: Day[] = [];
  for (let day: Day | undefined = first; day !== undefined && day <= last; day = dayAway(day, 1)) {
    days.push(day);
  }
  return days;
};

const isOn = ({ when }: CalendarEvent, range: DayRange): boolean => {
  const { first, last } = daysOfEvent(when);
  return first <= range.last && range.first <= last;
};

const keyOf = ({ calendar, id }: CalendarEvent): string => JSON.stringify([calendar, id]);

/** `kept` without the days read longest ago, and the events only on those, when there are too many. */
const withRoom = (kept: KeptEvents): KeptEvents => {
  if (kept.readAt.size <= MOST_DAYS) return kept;
  const readAt = new Map([...kept.readAt].toSorted(([, a], [, b]) => b - a).slice(0, MOST_DAYS));
  const days = [...readAt.keys()];
  const events = kept.events.filter((event) =>
    days.some((day) => isOn(event, { first: day, last: day })),
  );
  return { ...kept, events, readAt };
};

/** What is kept once the server answered `body` for the days of `range`, at `now`. */
export const takeInEvents = (
  kept: KeptEvents,
  body: EventsBody,
  range: DayRange,
  now: number,
): KeptEvents => {
  if (body.state === "off") return NO_EVENTS;
  if (body.state === "reconnect") return { ...kept, ended: true };
  const chosen = new Set(body.calendars.map(({ id }) => id));
  const unread = new Set(body.unread);
  const read = new Set(body.events.map(keyOf));
  const stay = kept.events.filter(
    (event) =>
      chosen.has(event.calendar) &&
      !read.has(keyOf(event)) &&
      (unread.has(event.calendar) || !isOn(event, range)),
  );
  return withRoom({
    calendars: body.calendars,
    events: [...stay, ...body.events],
    readAt: new Map([...kept.readAt, ...daysIn(range).map((day) => [day, now] as const)]),
    ended: false,
  });
};

/** `kept` as it is stored. */
export const storedKeptEvents = (kept: KeptEvents): unknown => ({
  version: 1,
  calendars: kept.calendars,
  events: kept.events,
  readAt: [...kept.readAt],
  ended: kept.ended,
});

/** Reads what `storedKeptEvents` gave; nothing kept when it is anything else. */
export const parseKeptEvents = (raw: unknown): KeptEvents => {
  if (!isRecord(raw) || raw["version"] !== 1 || !Array.isArray(raw["readAt"])) return NO_EVENTS;
  const { calendars, events } = raw;
  const body = parseEventsBody({ state: "on", calendars, events, unread: [] });
  if (body?.state !== "on") return NO_EVENTS;
  const readAt = raw["readAt"].flatMap((entry: unknown): [Day, number][] => {
    const pair: readonly unknown[] = Array.isArray(entry) ? entry : [];
    const [day, at] = pair;
    return typeof day === "string" && isDay(day) && typeof at === "number" ? [[day, at]] : [];
  });
  return {
    calendars: body.calendars,
    events: body.events,
    readAt: new Map(readAt),
    ended: raw["ended"] === true,
  };
};
