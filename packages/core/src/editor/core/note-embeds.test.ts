import { describe, expect, test } from "vitest";
import { embeddedPart } from "./embedded-part.ts";
import { noteEmbedAt, sectionNames } from "./note-embeds.ts";
import { lineText } from "./note-text.ts";
import { parseNote } from "./task-lines.ts";

const NOTE = `---
title: 甲
---

前言

# 行李

一個背包

## 衣服

三天份 ^clothes

# 交通

火車
`;

/** The lines shown of `text`, or why there are none. */
const shown = (text: string, subpath = "") => {
  const note = parseNote(text);
  const part = embeddedPart(note, subpath);
  if (part._tag !== "Lines") return part._tag;
  const { from, to } = part.range;
  return Array.from({ length: to - from + 1 }, (_, index) => lineText(note, from + index));
};

describe("what an embed shows of a note", () => {
  test("is all of it but its frontmatter, and the blank lines around it", () => {
    expect(shown(NOTE)).toHaveLength(13);
    expect(shown(NOTE)[0]).toBe("前言");
    expect(shown("一\r\n\r\n二\r\n")).toEqual(["一", "", "二"]);
  });

  test("is nothing of a note with frontmatter alone, or no text", () => {
    expect(shown("---\ntitle: 甲\n---\n\n")).toBe("Empty");
    expect(shown("")).toBe("Empty");
    expect(shown("\n \n")).toBe("Empty");
  });

  test("is a heading with all under it, one under another, or a block", () => {
    expect(shown(NOTE, "#行李")).toEqual([
      "# 行李",
      "",
      "一個背包",
      "",
      "## 衣服",
      "",
      "三天份 ^clothes",
    ]);
    expect(shown(NOTE, "#行李#衣服")).toEqual(["## 衣服", "", "三天份 ^clothes"]);
    expect(shown(NOTE, "#^clothes")).toEqual(["三天份 ^clothes"]);
  });

  test("is not the whole note when the part is not there", () => {
    expect(shown(NOTE, "#沒有")).toBe("NoSection");
    expect(shown(NOTE, "#交通#衣服")).toBe("NoSection");
    expect(shown(NOTE, "#^nothing")).toBe("NoSection");
  });

  test("is all of it where the part is not written yet", () => {
    expect(shown(NOTE, "#")).toEqual(shown(NOTE));
  });
});

test("the names of a part are as written, without their marks around them", () => {
  expect(sectionNames("")).toEqual([]);
  expect(sectionNames("#行李# 衣服 ")).toEqual(["行李", "衣服"]);
  expect(sectionNames("#^clothes")).toEqual(["^clothes"]);
});

test.each([
  ["![[甲#行李#衣服]]", "甲", "#行李#衣服"],
  ["![[甲#^clothes|別名]] ", "甲", "#^clothes"],
  ["![[#行李]]", "", "#行李"],
  [" ![[甲]]", "甲", ""],
  ["　　![[甲]]", "甲", ""],
])("%s names a note and a part of it", (line, target, subpath) => {
  expect(noteEmbedAt(parseNote(line), 0)).toMatchObject({ target, subpath });
});

test("indented as what continues a list item is, it is none", () => {
  expect(noteEmbedAt(parseNote("  ![[甲]]"), 0)).toBeUndefined();
  expect(noteEmbedAt(parseNote("- 項\n\t![[甲]]"), 1)).toBeUndefined();
});
