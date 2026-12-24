import { describe, expect, test } from "vitest";
import { calloutsOf, describeNoteLine, parseNoteText } from "./index.ts";

/** Every callout of a note of `lines`: its type, how it folds, its depth and the lines it covers. */
const callouts = (...lines: string[]) =>
  calloutsOf(parseNoteText(lines.join("\n"))).map(({ type, folding, depth, from, to }) => ({
    type,
    folding,
    depth,
    lines: [from, to],
  }));

const plain = (type: string, lines: readonly [number, number], depth = 1) => ({
  type,
  folding: undefined,
  depth,
  lines,
});

describe("which lines are a callout", () => {
  test("a quote whose first line is [!type] is one, up to the line that leaves the quote", () => {
    expect(callouts("前", "> [!info] 標題", "> 內容", ">", "> - 清單", "後")).toEqual([
      plain("info", [1, 4]),
    ]);
  });

  test("a title alone is one too, with or without text after the type", () => {
    expect(callouts("> [!info]")).toEqual([plain("info", [0, 0])]);
    expect(callouts(">[!info] 標題")).toEqual([plain("info", [0, 0])]);
  });

  test("the type is read whatever its case, and may be one Kushi does not know", () => {
    expect(callouts("> [!WARNING] 小心")).toEqual([plain("warning", [0, 0])]);
    expect(callouts("> [!我的類型] 標題")).toEqual([plain("我的類型", [0, 0])]);
  });

  test("a - or + right after the type says how it opens", () => {
    expect(callouts("> [!info]- 標題")).toMatchObject([{ folding: "folded" }]);
    expect(callouts("> [!info]+")).toMatchObject([{ folding: "unfolded" }]);
    expect(callouts("> [!info] - 標題")).toMatchObject([{ folding: undefined }]);
  });

  test("the title may follow the mark without a space", () => {
    expect(callouts("> [!info]標題")).toMatchObject([{ type: "info", folding: undefined }]);
    expect(callouts("> [!info]-標題")).toMatchObject([{ type: "info", folding: "folded" }]);
  });

  test("[!type] further down a quote is plain text", () => {
    expect(callouts("> 引用", "> [!info] 不是標題")).toEqual([]);
    expect(callouts("> > 深一層", "> [!info] 不是標題")).toEqual([]);
    expect(callouts("> [!info] 標題", "> [!note] 內容")).toEqual([plain("info", [0, 1])]);
  });

  test("what only looks like a type is plain text", () => {
    const texts = ["[!info] 沒有引用", "> [!] 沒有類型", "> [!info](a.md)"];
    expect(texts.filter((text) => callouts(text).length > 0)).toEqual([]);
    expect(callouts("```", "> [!info] 程式碼", "```")).toEqual([]);
  });

  test("one inside another is its own, and ends with its own depth", () => {
    expect(
      callouts(
        "> [!info] 外",
        "> 內容",
        "> > [!quote]- 內",
        "> > 原稿",
        "> 外面的內容",
        "> > [!tip]",
      ),
    ).toEqual([
      plain("info", [0, 5]),
      { type: "quote", folding: "folded", depth: 2, lines: [2, 3] },
      plain("tip", [5, 5], 2),
    ]);
  });

  test("one in a plain quote takes only the lines as deep as itself", () => {
    expect(callouts("> 引用", "> > [!info] 標題", "> > 內容", "> 引用")).toEqual([
      plain("info", [1, 2], 2),
    ]);
  });
});

describe("a callout's title line", () => {
  test("is the quote's marks, the type as one callout mark, then the title's own spans", () => {
    const note = parseNoteText("> [!info]- 有**粗體**");
    expect(describeNoteLine(note, 0)).toEqual({
      kind: "callout-title",
      quoteDepth: 1,
      callout: { type: "info", folding: "folded" },
      untitled: false,
      spans: [
        { from: 0, to: 1, role: "line-mark", styles: [], hangLevel: 1 },
        { from: 1, to: 2, role: "hanging-space", styles: [], hangLevel: 1 },
        { from: 2, to: 11, role: "callout-mark", styles: [] },
        { from: 11, to: 12, role: "text", styles: [] },
        { from: 12, to: 14, role: "inline-mark", styles: ["strong"], styled: { from: 12, to: 18 } },
        { from: 14, to: 16, role: "text", styles: ["strong"] },
        { from: 16, to: 18, role: "inline-mark", styles: ["strong"], styled: { from: 12, to: 18 } },
      ],
    });
  });

  test("with no text after the type is untitled", () => {
    for (const text of ["> [!info]", "> [!info]-  "]) {
      const note = parseNoteText(text);
      expect(describeNoteLine(note, 0)).toMatchObject({ kind: "callout-title", untitled: true });
      expect(describeNoteLine(note, 0).spans.at(-1)).toMatchObject({
        role: "callout-mark",
        to: text.length,
      });
    }
  });

  test("the lines under it are described as in any quote", () => {
    const note = parseNoteText("> [!info]\n> 內容\n> - 項目");
    expect(describeNoteLine(note, 1).kind).toBe("quote");
    expect(describeNoteLine(note, 2)).toMatchObject({ kind: "list-item", quoteDepth: 1 });
  });
});
