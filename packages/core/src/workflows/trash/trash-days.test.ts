import { expect, test } from "vitest";
import { notePath } from "../../core/vault/vault-contract.ts";
import type { TrashedFile } from "../../sync/protocol.ts";
import { trashDaysOf } from "./trash-days.ts";

/** As if deleted at `at`, where this device is. */
const deleted = (path: string, at: Date): TrashedFile => ({
  id: path,
  path: notePath(path),
  deletedAt: at.getTime(),
  hash: "",
});

const daysOf = (files: readonly TrashedFile[], now: Date) =>
  trashDaysOf(files, now).map(({ day, rows }) => [
    day,
    rows.map(({ file, daysLeft }) => `${file.path} ${daysLeft}`),
  ]);

test("deleted files are listed by the day they were deleted, the last first", () => {
  const now = new Date(2027, 0, 2, 9, 0);
  expect(
    daysOf(
      [
        deleted("早.md", new Date(2027, 0, 2, 0, 1)),
        deleted("昨晚.md", new Date(2027, 0, 1, 23, 59)),
        deleted("剛剛.md", new Date(2027, 0, 2, 8, 59)),
        deleted("去年.md", new Date(2026, 11, 5, 22, 16)),
      ],
      now,
    ),
  ).toEqual([
    ["2027-01-02", ["剛剛.md 30", "早.md 30"]],
    ["2027-01-01", ["昨晚.md 30"]],
    ["2026-12-05", ["去年.md 3"]],
  ]);
});

test("a file has a day left until it goes for good, and never less", () => {
  const at = new Date(2026, 11, 1, 12, 0);
  const leftAfter = (days: number, minutes: number) =>
    trashDaysOf([deleted("a.md", at)], new Date(at.getTime() + (days * 1440 + minutes) * 60_000))[0]
      ?.rows[0]?.daysLeft;
  expect(leftAfter(0, 0)).toBe(30);
  expect(leftAfter(1, -1)).toBe(30);
  expect(leftAfter(1, 1)).toBe(29);
  expect(leftAfter(28, 1)).toBe(2);
  expect(leftAfter(29, 1)).toBe(1);
  // The clock here is ahead of the server's, which still has it.
  expect(leftAfter(30, 5)).toBe(1);
});
