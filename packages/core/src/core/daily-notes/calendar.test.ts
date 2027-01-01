import { describe, expect, test } from "vitest";
import { notePath } from "../vault/vault-contract.ts";
import { dayInMonth, isMonth, monthAway, monthOf, monthWeeks } from "./calendar.ts";
import { daysWithNotes } from "./daily-notes.ts";

describe("the weeks of a month", () => {
  test.each([
    ["sunday", "one that begins on a Sunday", "2026-02", 4, "2026-02-01", "2026-02-28"],
    ["sunday", "one that begins on a Saturday", "2026-08", 6, "2026-07-26", "2026-09-05"],
    ["sunday", "February of a leap year", "2028-02", 5, "2028-01-30", "2028-03-04"],
    ["sunday", "the last of a year", "2026-12", 5, "2026-11-29", "2027-01-02"],
    ["monday", "one that begins on a Sunday", "2026-02", 5, "2026-01-26", "2026-03-01"],
    ["monday", "one that begins on a Monday", "2027-02", 4, "2027-02-01", "2027-02-28"],
    ["monday", "one that begins on a Sunday", "2026-11", 6, "2026-10-26", "2026-12-06"],
    ["monday", "the last of a year", "2026-12", 5, "2026-11-30", "2027-01-03"],
  ] as const)("from %s, of %s, %s: %i, %s to %s", (startsOn, _, month, count, first, last) => {
    const weeks = monthWeeks(month, startsOn);
    expect(weeks.map((week) => week.length)).toEqual(Array.from({ length: count }, () => 7));
    expect(weeks[0]?.[0]).toBe(first);
    expect(weeks.at(-1)?.[6]).toBe(last);
    // Every day of it, once and in order.
    const days = weeks.flat().map(String);
    expect(days).toEqual([...new Set(days)].toSorted((a, b) => a.localeCompare(b)));
  });

  test("the leap day is in it", () => {
    expect(monthWeeks("2028-02", "sunday").flat()).toContain("2028-02-29");
    expect(monthWeeks("2027-02", "sunday").flat()).not.toContain("2027-02-29");
  });

  test("before the first year and after the last there is no day", () => {
    expect(monthWeeks("0000-01", "sunday")[0]?.slice(0, 7)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      "0000-01-01",
    ]);
    expect(monthWeeks("9999-12", "sunday").at(-1)?.slice(5)).toEqual(["9999-12-31", undefined]);
    expect(monthWeeks("0000-01", "monday")[0]?.slice(4)).toEqual([
      undefined,
      "0000-01-01",
      "0000-01-02",
    ]);
    expect(monthWeeks("9999-12", "monday").at(-1)?.slice(4)).toEqual([
      "9999-12-31",
      undefined,
      undefined,
    ]);
  });
});

test("the month of a day", () => {
  expect(monthOf("2026-12-23")).toBe("2026-12");
});

test.each([
  ["2026-12-23", 1, "2027-01-23"],
  ["2027-01-23", -1, "2026-12-23"],
  // A shorter month has no such day: its last.
  ["2027-01-31", 1, "2027-02-28"],
  ["2028-03-31", -1, "2028-02-29"],
  ["9999-12-01", 1, undefined],
  ["0000-01-31", -1, undefined],
])("from %s, %i month away is %s", (day, count, expected) => {
  expect(monthAway(day, count)).toBe(expected);
});

test("the days with a note are those with one somewhere in the folder", () => {
  const files = [
    "日記/2026-12-22.md",
    "日記/2026/2026-12/2026-12-21.md",
    "日記/別的/2026-12-22.md",
    "日記/2026-12-20 週日.md",
    "日記/.trash/2026-12-19.md",
    "日記本/2026-12-18.md",
    "2026-12-17.md",
  ].map(notePath);
  expect([...daysWithNotes(notePath("日記"), files)].toSorted()).toEqual([
    "2026-12-21",
    "2026-12-22",
  ]);
});

test.each(["2026-12", "0000-01", "9999-12"])("%s is a month", (text) => {
  expect(isMonth(text)).toBe(true);
});
test.each(["", "2026", "2026-13", "2026-00", "2026-1", "26-12", "2026-12-01", "2026-12-"])(
  "%s is none",
  (text) => {
    expect(isMonth(text)).toBe(false);
  },
);

describe("the day looked at in a month", () => {
  const TODAY = "2026-12-23";
  test.each([
    ["with none chosen, today in its month", "2026-12", undefined, TODAY],
    ["with none chosen, the first of any other", "2027-01", undefined, "2027-01-01"],
    ["the one chosen", "2026-12", "2026-12-04", "2026-12-04"],
    ["one chosen of the month after, on screen with it", "2026-12", "2027-01-02", "2027-01-02"],
    ["not one that is not on screen", "2026-12", "2027-01-03", TODAY],
    ["not what is no day", "2027-01", "somewhen", "2027-01-01"],
  ])("%s", (_, month, chosen, day) => {
    expect(dayInMonth(month, chosen, TODAY, "sunday")).toBe(day);
  });

  test("with weeks from Monday, one on screen only then, and not one only there from Sunday", () => {
    expect(dayInMonth("2026-12", "2027-01-03", TODAY, "monday")).toBe("2027-01-03");
    expect(dayInMonth("2026-12", "2026-11-29", TODAY, "monday")).toBe(TODAY);
  });
});
