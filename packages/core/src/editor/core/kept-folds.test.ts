import { expect, test } from "vitest";
import { foldHeadings, foldsOnOpening, type NoteFolds, toggleFold, withSections } from "./folds.ts";
import { keptFoldsOf, openWithFolds } from "./kept-folds.ts";
import { parseNoteText } from "./note-text.ts";

const NOTE = [
  "# 旅行",
  "> [!info]+ 住宿",
  "> 河邊",
  "## 行李",
  "- [ ] 衣服",
  "\t- 外套",
  "# 之後",
  "寫",
];
const note = (lines: readonly string[]) => parseNoteText(lines.join("\n"));
const open = (lines: readonly string[]) => withSections(foldsOnOpening(note(lines)));
const foldedLines = (folds: NoteFolds) => [...folds.folded].toSorted((a, b) => a - b);

test("opened again, the headings and items that were folded are, whatever changed above them", () => {
  const kept = keptFoldsOf(toggleFold(toggleFold(open(NOTE), 3), 4));
  expect(foldedLines(openWithFolds(note(NOTE), kept))).toEqual([3, 4]);
  const now = ["新的", "", ...NOTE.with(4, "- [x] 衣服").with(3, "### 行李")];
  expect(foldedLines(openWithFolds(note(now), kept))).toEqual([5, 6]);
});

test("one with nothing under it any more is not", () => {
  const kept = keptFoldsOf(foldHeadings(open(NOTE)));
  expect(foldedLines(openWithFolds(note(NOTE.slice(0, 7)), kept))).toEqual([0, 3]);
});

test("callouts are not kept: they open as they are written", () => {
  expect(keptFoldsOf(toggleFold(open(NOTE), 1))).toEqual([]);
  const now = NOTE.with(1, "> [!info]- 住宿");
  expect(foldedLines(openWithFolds(note(now), keptFoldsOf(toggleFold(open(NOTE), 0))))).toEqual([
    0, 1,
  ]);
});

test("with nothing kept, only callouts are folded", () => {
  expect(foldedLines(openWithFolds(note(NOTE), undefined))).toEqual([]);
});

test("a note embedded is kept by its line: where that is now, or unfolded where it says something else", () => {
  const lines = ["前", "![[甲]]", "- 項", "\t- 下"];
  const kept = keptFoldsOf(toggleFold(open(lines), 1));
  expect(foldedLines(openWithFolds(note(["新", ...lines]), kept))).toEqual([2]);
  expect(foldedLines(openWithFolds(note(lines.with(1, "![[乙]]")), kept))).toEqual([]);
});
