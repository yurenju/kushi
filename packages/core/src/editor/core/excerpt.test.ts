import { describe, expect, test } from "vitest";
import { foldsOnOpening, noteBody, parseNote, sectionLines, topLines, wholeNote } from "./index.ts";

const NOTE = `---
title: 甲
---
開頭

# 第一章
一之一

## 做法
先磨豆

\`\`\`
# 不是標題
\`\`\`

## 結果
好喝

# 第二章：**收尾**
二之一

## 做法
再磨一次

### 細節
很細

`;

/** The text of the lines `subpath` shows of `text`, or undefined when there is no such section. */
const shown = (subpath: string, text = NOTE) => {
  const note = parseNote(text);
  const lines = sectionLines(note, subpath);
  return lines && note.lines.slice(lines.from, lines.to + 1).map((line) => line.text);
};

describe("a section named by a heading", () => {
  test("runs from the heading to the next as high, the lower ones and code included", () => {
    expect(shown("#第一章")).toEqual([
      "# 第一章",
      "一之一",
      "",
      "## 做法",
      "先磨豆",
      "",
      "```",
      "# 不是標題",
      "```",
      "",
      "## 結果",
      "好喝",
    ]);
    expect(shown("#結果")).toEqual(["## 結果", "好喝"]);
  });

  test("the first of that name counts, unless the headings above it are named too", () => {
    expect(shown("#做法")?.[1]).toBe("先磨豆");
    expect(shown("#第二章：收尾#做法")).toEqual(["## 做法", "再磨一次", "", "### 細節", "很細"]);
    expect(shown("#第二章：收尾#細節")).toEqual(["### 細節", "很細"]);
  });

  test("is found as Obsidian writes it: marks, the case and spaces aside", () => {
    expect(shown("#What is  it", "# WHAT is: *it*?\n答案")).toEqual(["# WHAT is: *it*?", "答案"]);
    expect(shown("#cafe\u0301", "## café ##\n一杯")).toEqual(["## café ##", "一杯"]);
  });

  test("one that is not there is none, a name in code or in the wrong chapter either", () => {
    expect(shown("#沒有")).toBeUndefined();
    expect(shown("#不是標題")).toBeUndefined();
    expect(shown("#第一章#細節")).toBeUndefined();
    expect(shown("#")).toBeUndefined();
    expect(shown("")).toBeUndefined();
  });
});

describe("a section named by a block's ID", () => {
  const text = `第一段
第二行 ^para

- 一
  - 一之一
    接著
- 二 ^item
  - 二之一
- 三

| a | b |
|---|---|
| 1 | 2 |

^table

> [!tip] 提示
> 內容

^callout

- [ ] 買票 ^t-abc`;

  test.each<[string, string[]]>([
    ["#^para", ["第一段", "第二行 ^para"]],
    ["#^ITEM", ["- 二 ^item", "  - 二之一"]],
    ["#^table", ["| a | b |", "|---|---|", "| 1 | 2 |"]],
    ["#^callout", ["> [!tip] 提示", "> 內容"]],
    ["#^t-abc", ["- [ ] 買票"]],
  ])("%s is the whole block, and not the ID on a line of its own", (subpath, lines) => {
    expect(shown(subpath, text)).toEqual(lines);
  });

  test("one that is not there is none", () => {
    expect(shown("#^nothing", text)).toBeUndefined();
    expect(shown("#^alone", "^alone")).toBeUndefined();
  });
});

describe("the top of a note", () => {
  const top = (text: string, count: number) => {
    const note = parseNote(text);
    const { from, to } = topLines(foldsOnOpening(note), wholeNote(note), count);
    return note.lines.slice(from, to + 1).map((line) => line.text);
  };

  test("is as many lines as asked for, or all there are", () => {
    expect(top("一\n二\n三", 2)).toEqual(["一", "二"]);
    expect(top("一\n二\n三", 9)).toEqual(["一", "二", "三"]);
  });

  test("never ends inside a code block or a callout, whose lines are drawn together", () => {
    expect(top("一\n```\n二\n三\n```\n四", 3)).toEqual(["一", "```", "二", "三", "```"]);
    expect(top("> [!note] 一\n> 二\n> 三\n\n四", 1)).toEqual(["> [!note] 一", "> 二", "> 三"]);
    expect(top("---\na: 1\nb: 2\n---\n一", 2)).toEqual(["---", "a: 1", "b: 2", "---"]);
  });

  test("does not count what a folded callout hides", () => {
    expect(top("> [!note]- 一\n> 二\n> 三\n四\n五\n六", 3)).toEqual([
      "> [!note]- 一",
      "> 二",
      "> 三",
      "四",
      "五",
    ]);
  });
});

describe("a note without its frontmatter", () => {
  const body = (text: string) => {
    const note = parseNote(text);
    const { from, to } = noteBody(note);
    return note.lines.slice(from, to + 1).map((line) => line.text);
  };

  test("starts at its first line with something on it", () => {
    expect(body("---\ntitle: 甲\n---\n\n  \n# 一\n\n二")).toEqual(["# 一", "", "二"]);
  });

  test("is nothing when frontmatter is all there is", () => {
    expect(body("---\ntitle: 甲\n---")).toEqual([]);
    expect(body("---\ntitle: 甲\n---\n\n")).toEqual([]);
  });

  test("is all of a note that has none, a divider at the top included", () => {
    expect(body("\n一")).toEqual(["", "一"]);
    expect(body("---\n一")).toEqual(["---", "一"]);
  });
});
