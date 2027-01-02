import { expect, test } from "vitest";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import type { RestoreReport, WhyNotRestored } from "@kushi/core/workflows/trash/trash-session.ts";
import { reportText } from "./trash-text.ts";

const file = (path: string) => ({ id: path, path: notePath(path), deletedAt: 0, hash: "" });
const back = (path: string, at = path) => ({ file: file(path), path: notePath(at) });
const not = (path: string, why: WhyNotRestored) => ({ file: file(path), why });

test.each<
  [what: string, RestoreReport["restored"], RestoreReport["left"], text: string, lines?: string[]]
>([
  ["one", [back("旅行/京都/a.md")], [], "已還原「a」到「旅行 / 京都」。"],
  ["one in no folder", [back("a.png")], [], "已還原「a.png」到最上層。"],
  [
    "one under another name",
    [back("生活/a.md", "生活/a 2.md")],
    [],
    "已還原成「a 2」，因為「生活」裡已經有「a」。",
  ],
  ["that in no folder", [back("a.md", "a 2.md")], [], "已還原成「a 2」，因為最上層已經有「a」。"],
  ["one, offline", [], [not("a.md", "offline")], "離線了，所以沒有還原「a」。"],
  ["one, the server failing", [], [not("a.md", "failed")], "無法還原「a」，請再試一次。"],
  [
    "one not there any more",
    [],
    [not("a.md", "gone")],
    "「a」已經不在垃圾桶裡，可能已經還原，或超過了 30 天。",
  ],
  [
    "one whose folder is a file now",
    [],
    [not("b/a.md", "folderTaken")],
    "沒有還原「a」，它還在垃圾桶裡，因為原本的目錄「b」的位置現在是一個檔案。",
  ],
  ["several", [back("a.md"), back("b.md")], [], "已還原 2 個檔案。"],
  [
    "several, one under another name",
    [back("a.md"), back("c/b.md", "c/b 2.md")],
    [],
    "已還原 2 個檔案。",
    ["已經有「c / b」，所以還原的檔案叫「b 2」。"],
  ],
  [
    "some of several",
    [back("a.md")],
    [
      not("b.md", "gone"),
      not("c.md", "failed"),
      not("d.md", "offline"),
      not("e/f.md", "folderTaken"),
      not("g.md", "offline"),
    ],
    "已還原 1 個檔案。",
    [
      "離線了，有 2 個沒有還原。",
      "有 1 個無法還原。",
      "有 1 個已經不在垃圾桶裡。",
      "有 1 個沒有還原，因為原本目錄的位置現在是一個檔案。",
    ],
  ],
  [
    "none of several",
    [],
    [not("a.md", "offline"), not("b.md", "offline")],
    "沒有還原任何檔案。",
    ["離線了，有 2 個沒有還原。"],
  ],
])("what is said of restoring %s", (_, restored, left, text, lines) => {
  expect(reportText({ restored, left })).toEqual(lines === undefined ? { text } : { text, lines });
});
