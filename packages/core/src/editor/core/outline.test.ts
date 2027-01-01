import { expect, test } from "vitest";
import { parseNoteText } from "./note-text.ts";
import { headingAt, headingsOf } from "./outline.ts";

const headings = (...lines: string[]) => headingsOf(parseNoteText(lines.join("\n")));

test("lists the headings in order, as deep as they are under the highest", () => {
  expect(headings("開頭", "## 茶", "水", "### 水溫", "## 咖啡", "#### 磨豆", "# 酒")).toEqual([
    { line: 1, title: "茶", depth: 1 },
    { line: 3, title: "水溫", depth: 2 },
    { line: 4, title: "咖啡", depth: 1 },
    { line: 5, title: "磨豆", depth: 3 },
    { line: 6, title: "酒", depth: 0 },
  ]);
});

test("leaves out what only looks like one: in a code block or the frontmatter, and a tag", () => {
  expect(
    headings("---", "# a: 1", "---", "```sh", "# 註解", "```", "#標籤", "# 真的").map(
      ({ title }) => title,
    ),
  ).toEqual(["真的"]);
});

test("says what a heading reads as, without its marks", () => {
  expect(
    headings("# **重要** [[筆記|別名]] 和 [網站](https://kushi.test/)", "# ").map(
      ({ title }) => title,
    ),
  ).toEqual(["重要 別名 和 網站", ""]);
});

test("none for a note without", () => {
  expect(headings("只有文字")).toEqual([]);
});

test("the section a line is in is that of the last heading up to it", () => {
  const all = headings("開頭", "# 甲", "文", "## 乙", "文");
  expect([0, 1, 2, 3, 4].map((line) => headingAt(all, line)?.title)).toEqual([
    undefined,
    "甲",
    "甲",
    "乙",
    "乙",
  ]);
});
