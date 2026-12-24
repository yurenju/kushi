import { afterEach, describe, expect, test, vi } from "vitest";
import {
  dayAway,
  dayLabel,
  fullDay,
  isDay,
  localDay,
  monthAndDay,
  nextMidnight,
  quickDays,
  weekdayOf,
} from "./days.ts";

test("a day is a date in the calendar", () => {
  expect(["2026-12-23", "2028-02-29"].every(isDay)).toBe(true);
  expect(["2026-2-3", "2026-02-29", "2026-13-01", "", "明天", "2026-12-23T00:00"].some(isDay)).toBe(
    false,
  );
});

test("the local day of a moment is the date on this device's calendar", () => {
  expect(localDay(new Date(2026, 11, 23, 0, 0))).toBe("2026-12-23");
  expect(localDay(new Date(2027, 0, 5, 23, 59))).toBe("2027-01-05");
});

test.each([
  ["2026-12-23", "今天"],
  ["2026-12-24", "明天"],
  ["2026-12-21", "12/21 過期"],
  ["2026-12-28", "12/28 週一"],
  ["2027-01-03", "1/3 週日"],
  // A year or more away, the date alone would be taken for the nearer one.
  ["2027-12-23", "2027/12/23 週四"],
  ["2025-12-20", "2025/12/20 過期"],
])("an open task on %s reads %s", (day, label) => {
  expect(dayLabel(day, "2026-12-23", "open")).toBe(label);
});

test("tomorrow is found across a month and a year", () => {
  expect(dayLabel("2027-01-01", "2026-12-31", "open")).toBe("明天");
  expect(dayLabel("2026-03-01", "2026-02-28", "open")).toBe("明天");
});

test("a finished task is never overdue", () => {
  expect(dayLabel("2026-12-21", "2026-12-23", "done")).toBe("12/21");
  expect(dayLabel("2026-12-26", "2026-12-23", "cancelled")).toBe("12/26");
  expect(dayLabel("2026-12-23", "2026-12-23", "done")).toBe("今天");
});

describe("the days offered at once", () => {
  test.each([
    ["a Wednesday", "2026-12-23", ["2026-12-23", "2026-12-24", "2026-12-28"]],
    [
      "a Monday: next Monday is a week away",
      "2026-12-21",
      ["2026-12-21", "2026-12-22", "2026-12-28"],
    ],
    ["a Sunday: next Monday is tomorrow", "2026-12-27", ["2026-12-27", "2026-12-28", "2026-12-28"]],
    ["the last day of a month", "2026-09-30", ["2026-09-30", "2026-10-01", "2026-10-05"]],
    ["the last day of a year", "2026-12-31", ["2026-12-31", "2027-01-01", "2027-01-04"]],
    ["the day before a leap day", "2028-02-28", ["2028-02-28", "2028-02-29", "2028-03-06"]],
  ])("on %s", (_, today, days) => {
    expect(quickDays(today)).toEqual([
      { name: "今天", day: days[0] },
      { name: "明天", day: days[1] },
      { name: "下週一", day: days[2] },
    ]);
  });
});

test("the month and day of a day, as a menu shows them", () => {
  expect(["2026-12-23", "2027-01-04"].map(monthAndDay)).toEqual(["12/23", "1/4"]);
});

describe("the next day begins at the next local midnight", () => {
  afterEach(() => vi.unstubAllEnvs());

  test.each([
    ["a day of 24 hours", "Asia/Taipei", new Date("2026-12-31T23:59:00+08:00"), 60_000],
    // Summer time ends at 02:00 on this day, and starts on the other.
    [
      "a day of 25 hours",
      "America/New_York",
      new Date("2026-11-01T00:00:00-04:00"),
      25 * 3_600_000,
    ],
    [
      "a day of 23 hours",
      "America/New_York",
      new Date("2026-03-08T00:00:00-05:00"),
      23 * 3_600_000,
    ],
  ])("%s", (_, zone, moment, away) => {
    vi.stubEnv("TZ", zone);
    expect(nextMidnight(moment).getTime() - moment.getTime()).toBe(away);
  });
});

test("the day of the week is the calendar's, wherever the device is", () => {
  expect(["2026-12-23", "2026-12-27", "2028-02-29"].map(weekdayOf)).toEqual([
    "週三",
    "週日",
    "週二",
  ]);
});

test.each([
  ["2026-12-23", 1, "2026-12-24"],
  ["2026-12-31", 1, "2027-01-01"],
  ["2027-01-01", -1, "2026-12-31"],
  ["2028-03-01", -1, "2028-02-29"],
  ["2026-12-23", 7, "2026-12-30"],
  // The years there is a way to write end here.
  ["9999-12-31", 1, undefined],
  ["0000-01-01", -1, undefined],
])("from %s, %i days away is %s", (day, count, expected) => {
  expect(dayAway(day, count)).toBe(expected);
});

test("a day in full, as it is read out", () => {
  expect(["2026-12-23", "2027-01-03"].map(fullDay)).toEqual([
    "2026 年 12 月 23 日 週三",
    "2027 年 1 月 3 日 週日",
  ]);
});
