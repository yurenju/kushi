import { describe, expect, test } from "vitest";
import { notePath } from "../vault/vault-contract.ts";
import { dailyNoteOn, dayOfDailyNote, newDailyNote } from "./daily-notes.ts";

const dayOf = (path: string, folder: string | undefined, others: readonly string[] = []) =>
  dayOfDailyNote(
    notePath(path),
    folder === undefined ? undefined : notePath(folder),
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

test("of two for one day, only the first by path is", () => {
  const [first, second] = ["日記/2025/2026-12-23.md", "日記/2026/2026-12-23.md"];
  expect(dayOf(first, "日記", [second])).toBe("2026-12-23");
  expect(dayOf(second, "日記", [first])).toBeUndefined();
  // One that is not a daily note itself takes nothing away.
  expect(dayOf(second, "日記", ["a/2026-12-23.md", "日記/2025/2026-12-22.md"])).toBe("2026-12-23");
});

describe("the note of a day", () => {
  const noteOn = (...notes: readonly string[]) =>
    dailyNoteOn("2026-12-23", notePath("日記"), notes.map(notePath));

  test("is found anywhere in the folder", () => {
    expect(noteOn("a.md", "日記/舊的/2026-12-23.md", "日記/2026-12-22.md")).toBe(
      "日記/舊的/2026-12-23.md",
    );
  });

  test("is none when only other folders have one of that name", () => {
    expect(noteOn("2026-12-23.md", "日記本/2026-12-23.md")).toBeUndefined();
  });

  test("is the first by path of two", () => {
    expect(noteOn("日記/2026/2026-12-23.md", "日記/2025/2026-12-23.md")).toBe(
      "日記/2025/2026-12-23.md",
    );
  });
});

test("a new one goes right in the folder", () => {
  expect(newDailyNote("2026-12-23", notePath("日記"))).toBe("日記/2026-12-23.md");
});
