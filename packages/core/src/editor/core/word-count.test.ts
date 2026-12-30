import { describe, expect, test } from "vitest";
import { parseNote } from "./task-lines.ts";
import { countNote, countSelected, countText } from "./word-count.ts";

const words = (text: string) => countText(text).words;
const characters = (text: string) => countText(text).characters;
const inNote = (text: string) => countNote(parseNote(text));

describe("countText", () => {
  test("a Chinese character is a word, and so is an English word", () => {
    expect(countText("今天用 Kushi 寫作")).toEqual({ words: 6, characters: 10 });
  });

  test("it is the same without spaces between the two", () => {
    expect(words("今天用Kushi寫作")).toBe(6);
  });

  test("Japanese counts by the character, with its long vowels and repeated ones", () => {
    expect(words("コンビニ")).toBe(4);
    expect(words("コーヒーを飲む")).toBe(7);
    expect(words("人々は時々")).toBe(5);
  });

  test("a word with an apostrophe, a number and a number with a unit are each one", () => {
    expect(words("don't stop")).toBe(2);
    expect(words("總共 1,234.5 元")).toBe(4);
    expect(words("5G手機")).toBe(3);
  });

  test("punctuation and emoji are characters, not words", () => {
    expect(countText("好，👨‍👩‍👧！")).toEqual({ words: 1, characters: 4 });
  });

  test("spaces and line breaks are neither", () => {
    expect(countText(" \t\u3000\n")).toEqual({ words: 0, characters: 0 });
    expect(characters("a b\nc")).toBe(3);
  });

  test("Korean counts by the word", () => {
    expect(words("한국어 단어 세기")).toBe(3);
  });
});

describe("countNote", () => {
  test("Markdown marks are not counted", () => {
    expect(inNote("## 標題\n\n- **粗體**\n1. `code`\n> 引用\n- [ ] 任務\n\n---")).toEqual({
      words: 2 + 2 + 1 + 2 + 2,
      characters: 2 + 2 + 4 + 2 + 2,
    });
  });

  test("a word whose marks end within it is one", () => {
    expect(inNote("[note](a.md)s").words).toBe(1);
  });

  test("the words at two lines' ends are two", () => {
    expect(inNote("one\ntwo").words).toBe(2);
  });

  test("properties are not counted", () => {
    expect(inNote("---\ntitle: 名稱\n---\n內文").words).toBe(2);
  });

  test("a link counts as its text, without its address", () => {
    expect(inNote("[看這裡](https://example.com/a) 和 [[資料夾/筆記|別名]]").words).toBe(6);
  });

  test("an image is not counted", () => {
    expect(inNote("![[a.png]]\n![圖](b.png)").characters).toBe(0);
  });

  test("the code in a code block is, without its fences", () => {
    expect(inNote("```js\nconst a\n```")).toEqual({ words: 2, characters: 6 });
  });

  test("a table counts as its cells read", () => {
    expect(inNote("| 甲 | b\\|c |\n| --- | --- |\n| 乙<br>丙 | d |")).toEqual({
      words: 6,
      characters: 1 + 3 + 2 + 1,
    });
  });

  test("a line counts anew once the lines around it make it something else", () => {
    const before = parseNote("**a**\nb");
    const [line, ...rest] = before.lines;
    expect(countNote(before).characters).toBe(2);
    const fence = { text: "```", ending: "\n" } as const;
    const lines = [fence, ...(line === undefined ? [] : [line]), fence, ...rest];
    expect(countNote({ lines }).characters).toBe("**a**b".length);
  });
});

describe("countSelected", () => {
  const selected = (text: string, from: readonly [number, number], to: readonly [number, number]) =>
    countSelected(parseNote(text), {
      anchor: { line: from[0], column: from[1] },
      focus: { line: to[0], column: to[1] },
    });

  test("counts from one end to the other, whichever way it was made", () => {
    const text = "一二三\n四五六\n七八九";
    expect(selected(text, [0, 1], [2, 1]).words).toBe(6);
    expect(selected(text, [2, 1], [0, 1]).words).toBe(6);
  });

  test("part of a bold text counts without its marks", () => {
    expect(selected("**粗體字**", [0, 0], [0, 4]).characters).toBe(2);
  });

  test("a link selected into its address counts as what of its text is selected", () => {
    expect(selected("[看這裡](https://example.com)", [0, 2], [0, 12]).characters).toBe(2);
  });
});
