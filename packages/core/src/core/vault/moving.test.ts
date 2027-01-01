import { expect, test } from "vitest";
import { createMemoryVault } from "./memory-vault.ts";
import { movedWhole, moveFolder } from "./moving.ts";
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

test("a folder is moved into one already there only when that may be there", async () => {
  const vault = createMemoryVault({ name: "v", files: { "新/a.md": "甲", "舊/別的.md": "" } });
  const move = {
    folders: [notePath("舊")],
    files: map([["新/a.md", "舊/a.md"]]),
    left: [notePath("新")],
  };
  expect(await moveFolder(vault, move)).toMatchObject({ error: { _tag: "AlreadyExists" } });
  expect(vault.textOf("新/a.md")).toBe("甲");
  expect(await moveFolder(vault, move, (folder) => folder === "舊")).toMatchObject({ _tag: "Ok" });
  expect(vault.textOf("舊/a.md")).toBe("甲");
  expect(vault.textOf("舊/別的.md")).toBe("");
});
