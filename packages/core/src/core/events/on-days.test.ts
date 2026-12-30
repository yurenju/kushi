import { afterEach, describe, expect, test, vi } from "vitest";
import type { CalendarEvent, EventWhen } from "./event.ts";
import { daysOfEvent, eventsOn, startOnDay } from "./on-days.ts";

afterEach(() => vi.unstubAllEnvs());

const event = (id: string, when: EventWhen, title = id): CalendarEvent => ({
  id,
  calendar: "mine",
  title,
  when,
});
const times = (start: string, end: string): EventWhen => ({
  _tag: "Times",
  start: Date.parse(start),
  end: Date.parse(end),
});
const days = (first: string, last: string): EventWhen => ({ _tag: "Days", first, last });

describe("the days an event is on", () => {
  test.each([
    ["an evening", "Asia/Taipei", "2026-12-30T19:00+08:00", "2026-12-30T20:30+08:00", "30", "30"],
    // The same moments, seen from where it is still morning, or the day before.
    [
      "from New York",
      "America/New_York",
      "2026-12-30T09:00+08:00",
      "2026-12-30T10:00+08:00",
      "29",
      "29",
    ],
    [
      "until midnight",
      "Asia/Taipei",
      "2026-12-30T22:00+08:00",
      "2026-12-31T00:00+08:00",
      "30",
      "30",
    ],
    [
      "past midnight",
      "Asia/Taipei",
      "2026-12-30T22:00+08:00",
      "2026-12-31T00:01+08:00",
      "30",
      "31",
    ],
    [
      "no time at all",
      "Asia/Taipei",
      "2026-12-30T00:00+08:00",
      "2026-12-30T00:00+08:00",
      "30",
      "30",
    ],
  ])("%s, in %s", (_, zone, start, end, first, last) => {
    vi.stubEnv("TZ", zone);
    expect(daysOfEvent(times(start, end))).toEqual({
      first: `2026-12-${first}`,
      last: `2026-12-${last}`,
    });
  });

  test("a day of 23 hours ends at its own midnight", () => {
    vi.stubEnv("TZ", "America/New_York");
    expect(daysOfEvent(times("2026-03-08T00:00-05:00", "2026-03-09T00:00-04:00"))).toEqual({
      first: "2026-03-08",
      last: "2026-03-08",
    });
  });

  test.each(["Pacific/Kiritimati", "Pacific/Pago_Pago"])(
    "whole days are the dates written, in %s too",
    (zone) => {
      vi.stubEnv("TZ", zone);
      const trip = [event("trip", days("2026-12-30", "2027-01-02"))];
      const on = ["2026-12-29", "2026-12-30", "2027-01-02", "2027-01-03"].map(
        (day) => eventsOn(trip, day).length,
      );
      expect(on).toEqual([0, 1, 1, 0]);
    },
  );
});

test("on a day, whole days come first, and the others by when they start", () => {
  vi.stubEnv("TZ", "Asia/Taipei");
  const events = [
    event("dinner", times("2026-12-30T19:00+08:00", "2026-12-30T20:30+08:00")),
    event("holiday", days("2026-12-30", "2026-12-30")),
    event("dentist", times("2026-12-30T10:30+08:00", "2026-12-30T11:15+08:00")),
    event("night train", times("2026-12-29T23:00+08:00", "2026-12-30T07:00+08:00")),
    event("away", days("2026-12-28", "2027-01-02")),
    event("tomorrow", days("2026-12-31", "2026-12-31")),
  ];
  expect(eventsOn(events, "2026-12-30").map(({ id }) => id)).toEqual([
    "away",
    "holiday",
    "night train",
    "dentist",
    "dinner",
  ]);
});

test("the time an event starts is written on its first day alone", () => {
  vi.stubEnv("TZ", "Asia/Taipei");
  const train = event("train", times("2026-12-29T23:00+08:00", "2026-12-30T07:00+08:00"));
  expect(startOnDay(train, "2026-12-29")).toEqual(new Date("2026-12-29T23:00+08:00"));
  expect(startOnDay(train, "2026-12-30")).toBeUndefined();
  expect(startOnDay(event("all day", days("2026-12-29", "2026-12-29")), "2026-12-29")).toBe(
    undefined,
  );
});
