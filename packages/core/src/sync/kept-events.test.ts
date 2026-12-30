import { describe, expect, it } from "vitest";
import type { CalendarEvent } from "../core/events/index.ts";
import type { EventsBody } from "./events-http.ts";
import {
  type KeptEvents,
  NO_EVENTS,
  parseKeptEvents,
  storedKeptEvents,
  takeInEvents,
} from "./kept-events.ts";

const ME = { id: "me", name: "我", color: "#039be5" };
const HOME = { id: "home", name: "家人", color: "#33b679" };

const onDays = (id: string, first: string, last = first, calendar = "me"): CalendarEvent => ({
  id,
  calendar,
  title: id,
  when: { _tag: "Days", first, last },
});

const on = (
  events: readonly CalendarEvent[],
  more: Partial<Pick<Extract<EventsBody, { state: "on" }>, "calendars" | "unread">> = {},
): EventsBody => ({ state: "on", calendars: [ME, HOME], events, unread: [], ...more });

const WEEK = { first: "2026-12-20", last: "2026-12-26" };
const NEXT = { first: "2026-12-27", last: "2027-01-02" };

/** What is kept after these answers, each at a minute of its own. */
const after = (...answers: readonly (readonly [EventsBody, typeof WEEK])[]): KeptEvents =>
  answers.reduce<KeptEvents>(
    (kept, [body, range], index) => takeInEvents(kept, body, range, (index + 1) * 60_000),
    NO_EVENTS,
  );
const ids = ({ events }: KeptEvents) => events.map(({ id }) => id).toSorted();

describe("takeInEvents", () => {
  it("puts what was read of some days in place of what was there, and leaves other days", () => {
    const kept = after(
      [on([onDays("old", "2026-12-21")]), WEEK],
      [on([onDays("later", "2026-12-28")]), NEXT],
      [on([onDays("new", "2026-12-22")]), WEEK],
    );
    expect(ids(kept)).toEqual(["later", "new"]);
    expect(kept.readAt.get("2026-12-26")).toBe(180_000);
    expect(kept.readAt.get("2026-12-27")).toBe(120_000);
    expect(kept.calendars).toEqual([ME, HOME]);
  });

  it("has an event once that moved, or that is on the days of two answers", () => {
    const trip = onDays("trip", "2026-12-25", "2026-12-28");
    const kept = after(
      [on([trip, onDays("moved", "2026-12-21")]), WEEK],
      [on([trip, onDays("moved", "2026-12-29")]), NEXT],
    );
    expect(ids(kept)).toEqual(["moved", "trip"]);
    // Taken off the calendar: off the days on both sides.
    expect(ids(takeInEvents(kept, on([]), WEEK, 1))).toEqual(["moved"]);
  });

  it("keeps two events with one ID in two calendars", () => {
    const both = [onDays("same", "2026-12-21"), onDays("same", "2026-12-21", undefined, "home")];
    expect(ids(after([on(both), WEEK]))).toEqual(["same", "same"]);
  });

  it("keeps the events last read of a calendar that could not be read", () => {
    const kept = after(
      [on([onDays("mine", "2026-12-21"), onDays("theirs", "2026-12-21", undefined, "home")]), WEEK],
      [on([], { unread: ["home"] }), WEEK],
    );
    expect(ids(kept)).toEqual(["theirs"]);
  });

  it("drops a calendar no longer chosen from every day", () => {
    const kept = after(
      [on([onDays("a", "2026-12-28", undefined, "home"), onDays("b", "2026-12-28")]), NEXT],
      [on([], { calendars: [ME] }), WEEK],
    );
    expect(ids(kept)).toEqual(["b"]);
  });

  it("drops everything once nothing is linked", () => {
    expect(after([on([onDays("a", "2026-12-21")]), WEEK], [{ state: "off" }, WEEK])).toEqual(
      NO_EVENTS,
    );
  });

  it("keeps everything while it has to be linked again, and says so until it is", () => {
    const read = after([on([onDays("a", "2026-12-21")]), WEEK]);
    const ended = takeInEvents(read, { state: "reconnect" }, NEXT, 5);
    expect(ended).toEqual({ ...read, ended: true });
    expect(takeInEvents(ended, on([]), NEXT, 6).ended).toBe(false);
  });

  it("forgets the days read longest ago once there are too many", () => {
    const weeks = Array.from({ length: 60 }, (_, index) => {
      const first = new Date(Date.UTC(2026, 0, 4 + index * 7));
      const last = new Date(Date.UTC(2026, 0, 10 + index * 7));
      const [from = "", to = ""] = [first, last].map((day) => day.toISOString().slice(0, 10));
      return [on([onDays(`w${index}`, from)]), { first: from, last: to }] as const;
    });
    const kept = after(...weeks);
    expect(kept.readAt.size).toBeLessThanOrEqual(400);
    expect(ids(kept)).not.toContain("w0");
    expect(ids(kept)).toContain("w59");
  });
});

describe("storedKeptEvents", () => {
  it("is read back as it was", () => {
    const kept = takeInEvents(
      after([on([onDays("a", "2026-12-21")]), WEEK]),
      { state: "reconnect" },
      WEEK,
      9,
    );
    expect(parseKeptEvents(JSON.parse(JSON.stringify(storedKeptEvents(kept))))).toEqual(kept);
  });

  it("is nothing kept when it makes no sense", () => {
    for (const raw of [undefined, 1, {}, { version: 2 }]) {
      expect(parseKeptEvents(raw)).toEqual(NO_EVENTS);
    }
  });
});
