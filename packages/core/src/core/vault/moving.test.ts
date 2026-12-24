import { expect, test } from "vitest";
import { movedWhole } from "./moving.ts";
import { notePath } from "./vault-contract.ts";

const map = (pairs: readonly (readonly [string, string])[]) =>
  new Map(pairs.map(([from, to]) => [notePath(from), notePath(to)]));

test("of a folder moved in part, the folders inside it with nothing left are where their files are", () => {
  const planned = [
    ["生活/日記/2026/一.md", "舊/人生/日記/2026/一.md"],
    ["生活/日記/二.md", "舊/人生/日記/二.md"],
    ["生活/範本/每日.md", "舊/人生/範本/每日.md"],
    ["生活/範本/每週.md", "舊/人生/範本/每週.md"],
  ] as const;
  const moved = planned.slice(0, 3);
  expect([...movedWhole(map(planned), map(moved))]).toEqual([
    ...moved,
    ["生活/日記/2026", "舊/人生/日記/2026"],
    ["生活/日記", "舊/人生/日記"],
  ]);
});
