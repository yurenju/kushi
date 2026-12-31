import { describe, expect, test } from "vitest";
import { cleanNoteTitle, noteTitleOf, withNoteTitle } from "./note-title.ts";

describe("what counts as a note's title", () => {
  test.each([
    ["---\ntitle: 十月號投稿\n---\n內文", "十月號投稿"],
    ['---\ndate: 2026-12-30\ntitle: "日漫：看不懂" # 暫定\n---\n', "日漫：看不懂"],
    ["\uFEFF---\r\ntitle:   前後有空白  \r\n---\r\n內文", "前後有空白"],
    ['---\ntitle: "  a  "\n...\n', "a"],
    ["---\ntitle: 2026\n---", "2026"],
  ])("%j", (text, title) => {
    expect(noteTitleOf(text)).toBe(title);
  });

  test.each([
    ["no frontmatter", "# 標題\n\ntitle: 不是"],
    ["frontmatter never closed", "---\ntitle: 打到一半\n內文"],
    ["none among the properties", "---\ntags: [a]\n---\n"],
    ["empty", "---\ntitle:\n---\n"],
    ["YAML's null", "---\ntitle: null\n---\n"],
    ["only spaces", '---\ntitle: "  "\n---\n'],
    ["a list", "---\ntitle: [甲, 乙]\n---\n"],
    ["a list of one", "---\ntitle:\n  - 甲\n---\n"],
    ["a block of text", "---\ntitle: |\n  第一行\n  第二行\n---\n"],
    ["several lines in quotes", '---\ntitle: "一\\n二"\n---\n'],
    ["a mapping", "---\ntitle:\n  a: 1\n---\n"],
    ["properties that cannot be read", "---\ntitle: 甲\n- 清單\n---\n"],
    ["the same property twice", "---\ntitle: 甲\ntitle: 乙\n---\n"],
    ["below the frontmatter", "---\na: 1\n---\ntitle: 甲\n---\n"],
  ])("%s has none", (_, text) => {
    expect(noteTitleOf(text)).toBeUndefined();
  });
});

describe("writing a title back", () => {
  test.each([
    "新的標題",
    "標題：副標",
    "a: b",
    'say "hi"',
    "# 不是註解",
    "2026",
    "yes",
    "'x'",
    "path/to\\x",
    "[a]",
  ])("%j is read back as the same text, every other byte as it was", (title) => {
    const head = "\uFEFF---\r\ndate:  2026-12-30\r\n";
    const tail = "  # 暫定\r\ntags: [a,  b]\r\n---\r\n# 內文\n結尾沒有換行  ";
    const changed = withNoteTitle(`${head}title: 舊的${tail}`, title);
    expect(changed).toBeDefined();
    expect(noteTitleOf(changed ?? "")).toBe(title);
    expect(changed?.startsWith(`${head}title: `)).toBe(true);
    expect(changed?.endsWith(tail)).toBe(true);
  });

  test("the name and the quotes of the property stay where they are", () => {
    expect(withNoteTitle("---\n\"title\" :  '舊的'\n---\n", "新的")).toBe(
      '---\n"title" :  新的\n---\n',
    );
  });

  test("a note without a title is left alone", () => {
    expect(withNoteTitle("---\ntitle: [甲]\n---\n", "新的")).toBeUndefined();
    expect(withNoteTitle("內文", "新的")).toBeUndefined();
  });
});

test("a title typed or pasted is one line, without the spaces around it", () => {
  expect(cleanNoteTitle("  第一行\r\n  第二行\n")).toBe("第一行 第二行");
  expect(cleanNoteTitle(" \n ")).toBe("");
});
