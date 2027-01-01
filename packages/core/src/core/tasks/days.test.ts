import { afterEach, describe, expect, test, vi } from "vitest";
import {
  dayAway,
  daysOfWeek,
  dayToSay,
  finishDays,
  isDay,
  isYearAway,
  localDay,
  momentOfDay,
  nextMidnight,
  quickDays,
  weekAway,
  weekStart,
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

const DATE = { withWeekday: false, overdue: false };

test.each([
  ["2026-12-23", "today"],
  ["2026-12-24", "tomorrow"],
  ["2026-12-21", { ...DATE, overdue: true }],
  ["2026-12-28", { ...DATE, withWeekday: true }],
])("what an open task on %s says of its day", (day, said) => {
  expect(dayToSay(day, "2026-12-23", "open")).toEqual(said);
});

test("a day is a year away from 365 days on, either way", () => {
  const away = (day: string) => isYearAway(day, "2026-12-23");
  expect(["2027-12-22", "2025-12-24", "2026-12-23"].some(away)).toBe(false);
  expect(["2027-12-23", "2025-12-23"].every(away)).toBe(true);
});

test("tomorrow is found across a month and a year", () => {
  expect(dayToSay("2027-01-01", "2026-12-31", "open")).toBe("tomorrow");
  expect(dayToSay("2026-03-01", "2026-02-28", "open")).toBe("tomorrow");
});

test("a finished task is never overdue", () => {
  expect(dayToSay("2026-12-21", "2026-12-23", "done")).toEqual(DATE);
  expect(dayToSay("2026-12-26", "2026-12-23", "cancelled")).toEqual(DATE);
  expect(dayToSay("2026-12-23", "2026-12-23", "done")).toBe("today");
});

describe("the days offered at once", () => {
  test.each([
    ["a Wednesday", "2026-12-23", ["2026-12-23", "2026-12-24", "2026-12-28"]],
    [
      "a Monday: next Monday is a week away",
      "2026-12-21",
      ["2026-12-21", "2026-12-22", "2026-12-28"],
    ],
    ["the last day of a month", "2026-09-30", ["2026-09-30", "2026-10-01", "2026-10-05"]],
    ["the last day of a year", "2026-12-31", ["2026-12-31", "2027-01-01", "2027-01-04"]],
    ["the day before a leap day", "2028-02-28", ["2028-02-28", "2028-02-29", "2028-03-06"]],
  ])("on %s", (_, today, days) => {
    expect(quickDays(today)).toEqual([
      { name: "today", day: days[0] },
      { name: "tomorrow", day: days[1] },
      { name: "nextMonday", day: days[2] },
    ]);
  });

  test("on a Sunday, next Monday is tomorrow, offered once", () => {
    expect(quickDays("2026-12-27")).toEqual([
      { name: "today", day: "2026-12-27" },
      { name: "tomorrow", day: "2026-12-28" },
    ]);
  });
});

test("the days a task was finished on most: today, yesterday, and the one it was planned for when before both", () => {
  const today = "2027-01-01";
  const usual = [
    { name: "today", day: today },
    { name: "yesterday", day: "2026-12-31" },
  ];
  for (const planned of [null, "2027-01-05", today, "2026-12-31"]) {
    expect(finishDays(today, planned)).toEqual(usual);
  }
  expect(finishDays(today, "2026-12-30")).toEqual([
    ...usual,
    { name: "planned", day: "2026-12-30" },
  ]);
});

test("the date of a day is the calendar's, wherever the device is, when read in UTC", () => {
  expect(momentOfDay("2028-02-29").toISOString()).toBe("2028-02-29T00:00:00.000Z");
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

test.each([
  ["sunday", "2026-12-27", "2026-12-27"],
  ["sunday", "2026-12-26", "2026-12-20"],
  ["sunday", "2027-01-01", "2026-12-27"],
  ["sunday", "0000-01-01", "0000-01-01"],
  ["monday", "2026-12-27", "2026-12-21"],
  ["monday", "2026-12-28", "2026-12-28"],
  ["monday", "2027-01-03", "2026-12-28"],
  ["monday", "0000-01-02", "0000-01-01"],
  ["monday", "0000-01-03", "0000-01-03"],
  ["monday", "9999-12-31", "9999-12-27"],
] as const)("with weeks from %s, that of %s begins on %s", (startsOn, day, first) => {
  expect(weekStart(day, startsOn)).toBe(first);
});

test.each([
  ["sunday", "2026-12-23", 1, "2026-12-30"],
  ["sunday", "2026-12-31", -1, "2026-12-24"],
  // The first week and the last are short: the same day of the week may not be there.
  ["sunday", "0000-01-05", -1, "0000-01-01"],
  ["sunday", "0000-01-01", -1, undefined],
  ["sunday", "9999-12-25", 1, "9999-12-31"],
  ["sunday", "9999-12-26", 1, undefined],
  ["monday", "2026-12-27", 1, "2027-01-03"],
  ["monday", "2027-01-03", -1, "2026-12-27"],
  ["monday", "0000-01-03", -1, "0000-01-01"],
  ["monday", "0000-01-02", -1, undefined],
  ["monday", "9999-12-26", 1, "9999-12-31"],
  ["monday", "9999-12-27", 1, undefined],
] as const)(
  "with weeks from %s, from %s, %i weeks away is %s",
  (startsOn, day, count, expected) => {
    expect(weekAway(day, count, startsOn)).toBe(expected);
  },
);

test("a week is seven days, over a month's end too, and the last one those there are", () => {
  expect(daysOfWeek("2026-12-27")).toEqual([
    "2026-12-27",
    "2026-12-28",
    "2026-12-29",
    "2026-12-30",
    "2026-12-31",
    "2027-01-01",
    "2027-01-02",
  ]);
  expect(daysOfWeek("9999-12-26").at(-1)).toBe("9999-12-31");
});
