import { describe, expect, test } from "vitest";
import { notePath } from "../vault/vault-contract.ts";
import {
  dailyNoteOn,
  type DailyNotesSubfolders,
  dailyNotesAmong,
  dayOfDailyNote,
  newDailyNote,
} from "./daily-notes.ts";

const dayOf = (
  path: string,
  folder: string | undefined,
  others: readonly string[] = [],
  subfolders: DailyNotesSubfolders = "none",
) =>
  dayOfDailyNote(
    notePath(path),
    folder === undefined ? undefined : notePath(folder),
    subfolders,
    [path, ...others].map(notePath),
  );

test.each([["日記/2026-12-23.md"], ["日記/2026/2026-12/2026-12-23.md"]])(
  "%s, somewhere in the folder, is its day's",
  (path) => {
    expect(dayOf(path, "日記")).toBe("2026-12-23");
  },
);

test.each([
  ["2026-12-23.md", "outside the folder"],
  ["日記本/2026-12-23.md", "in a folder whose name only begins the same"],
  ["日記/2026-02-30.md", "no date there is"],
  ["日記/2026-12-23 週三.md", "more than the date"],
  ["日記/2026-12-23.txt", "not a note"],
  ["日記/12-23.md", "no year"],
])("%s is a plain note: %s", (path) => {
  expect(dayOf(path, "日記")).toBeUndefined();
});

test("the folder's letters written another way are the same folder", () => {
  expect(dayOf("ガーデン/2026-12-23.md".normalize("NFD"), "ガーデン".normalize("NFC"))).toBe(
    "2026-12-23",
  );
});

test("with no folder set, no note is a daily one", () => {
  expect(dayOf("日記/2026-12-23.md", undefined)).toBeUndefined();
});

test("of two for one day, only the one where the rule puts new ones is", () => {
  const [flat, inYear] = ["日記/2026-12-23.md", "日記/2026/2026-12-23.md"];
  expect(dayOf(inYear, "日記", [flat], "year")).toBe("2026-12-23");
  expect(dayOf(flat, "日記", [inYear], "year")).toBeUndefined();
});

test("of two for one day, neither where the rule puts new ones, only the first by path is", () => {
  const [first, second] = ["日記/2025/2026-12-23.md", "日記/2026/2026-12-23.md"];
  expect(dayOf(first, "日記", [second])).toBe("2026-12-23");
  expect(dayOf(second, "日記", [first])).toBeUndefined();
  // One that is not a daily note itself takes nothing away.
  expect(dayOf(second, "日記", ["a/2026-12-23.md", "日記/2025/2026-12-22.md"])).toBe("2026-12-23");
});

describe("the note of a day", () => {
  const noteOn = (subfolders: DailyNotesSubfolders, ...notes: readonly string[]) =>
    dailyNoteOn("2026-12-23", notePath("日記"), subfolders, notes.map(notePath));

  test("is found anywhere in the folder, whatever the rule for new ones", () => {
    expect(noteOn("month", "a.md", "日記/舊的/2026-12-23.md", "日記/2026-12-22.md")).toBe(
      "日記/舊的/2026-12-23.md",
    );
  });

  test("is none when only other folders have one of that name", () => {
    expect(noteOn("none", "2026-12-23.md", "日記本/2026-12-23.md")).toBeUndefined();
  });

  test("of two, is the one where the rule puts new ones", () => {
    const two = ["日記/2026-12-23.md", "日記/2026/2026-12-23.md"];
    expect(noteOn("none", ...two)).toBe("日記/2026-12-23.md");
    expect(noteOn("year", ...two)).toBe("日記/2026/2026-12-23.md");
  });

  test("of two, neither where the rule puts new ones, is the first by path", () => {
    expect(noteOn("month", "日記/2026/2026-12-23.md", "日記/2025/2026-12-23.md")).toBe(
      "日記/2025/2026-12-23.md",
    );
  });
});

test.each([
  ["none", "日記/2026-12-23.md"],
  ["year", "日記/2026/2026-12-23.md"],
  ["month", "日記/2026/2026-12/2026-12-23.md"],
] as const)("a new one with subfolders by %s is %s", (subfolders, path) => {
  expect(newDailyNote("2026-12-23", notePath("日記"), subfolders)).toBe(path);
});

test("the daily notes among many are those each is by itself", () => {
  const folder = notePath("日記");
  const notes = [
    "日記/2026-12-22.md",
    "日記/2026/2026-12-22.md",
    "日記/舊的/2026-12-23.md",
    "別的/2026-12-24.md",
    "日記/散步.md",
  ].map((path) => notePath(path));
  const each = notes.filter((path) => dayOfDailyNote(path, folder, "none", notes) !== undefined);
  expect([...dailyNotesAmong(folder, "none", notes)]).toEqual(each);
  expect(each).toEqual(["日記/2026-12-22.md", "日記/舊的/2026-12-23.md"]);
  expect(dailyNotesAmong(undefined, "none", notes).size).toBe(0);
});
