import { describe, expect, test } from "vitest";
import {
  foldedCalloutAround,
  foldsAfter,
  foldsOnOpening,
  hiddenBetween,
  type NoteFolds,
  toggleFold,
  unfoldFor,
} from "./callout-folds.ts";
import type { Selection } from "./selection.ts";
import { parseNoteText } from "./note-text.ts";

const note = (...lines: string[]) => parseNoteText(lines.join("\n"));
const open = (...lines: string[]) => foldsOnOpening(note(...lines));
const foldedLines = (folds: NoteFolds) => [...folds.folded].toSorted((a, b) => a - b);
const caret = (line: number, column: number): Selection => ({
  anchor: { line, column },
  focus: { line, column },
});

describe("folds of a note just opened", () => {
  test("a - is folded; a + and none are not", () => {
    const folds = open("> [!info]- 一", "> 內容", "", "> [!info]+ 二", "", "> [!info] 三");
    expect(foldedLines(folds)).toEqual([0]);
  });

  test("one inside another has its own", () => {
    const folds = open("> [!info]+ 外", "> > [!tip]- 內", "> > 內容");
    expect(foldedLines(folds)).toEqual([1]);
  });
});

describe("toggleFold", () => {
  test("folds and unfolds one callout, the ones inside it staying as they are", () => {
    const folds = open("> [!info]- 外", "> > [!tip]- 內", "> > 內容");
    const unfolded = toggleFold(folds, 0);
    expect(foldedLines(unfolded)).toEqual([1]);
    expect(foldedLines(toggleFold(unfolded, 0))).toEqual([0, 1]);
  });

  test("leaves a callout without - or + as it is", () => {
    expect(foldedLines(toggleFold(open("> [!info] 標題", "> 內容"), 0))).toEqual([]);
  });
});

describe("the folded callout around a line", () => {
  const folds = open("前", "> [!info]- 外", "> 內容", "> > [!tip]- 內", "> > 內容", "後");

  test("is the outermost one that hides it, not the one it is the title of", () => {
    const hiding = [0, 1, 2, 3, 4, 5].map((line) => foldedCalloutAround(folds, line)?.from);
    expect(hiding).toEqual([undefined, undefined, 1, 1, 1, undefined]);
  });

  test("hides a range that reaches any of its content", () => {
    expect(hiddenBetween(folds, { line: 0, column: 0 }, { line: 1, column: 12 })).toBe(false);
    expect(hiddenBetween(folds, { line: 1, column: 12 }, { line: 5, column: 0 })).toBe(true);
    expect(hiddenBetween(folds, { line: 5, column: 0 }, { line: 5, column: 1 })).toBe(false);
  });
});

describe("folds after an edit", () => {
  const after = (
    folds: NoteFolds,
    lines: string[],
    from: number,
    removed: number,
    inserted: number,
  ) => foldedLines(foldsAfter(folds, note(...lines), { from, removed, inserted }));

  test("elsewhere follow their callouts", () => {
    const folds = open("前", "> [!info]- 一", "> 內容", "後");
    expect(after(folds, ["前", "新", "> [!info]- 一", "> 內容", "後"], 0, 1, 2)).toEqual([2]);
    expect(after(folds, ["> [!info]- 一", "> 內容", "後"], 0, 1, 0)).toEqual([0]);
    expect(after(folds, ["前", "> [!info]- 一", "> 內容", "後面"], 3, 1, 1)).toEqual([1]);
  });

  test("in the title keep the state, folded or not", () => {
    const folds = open("> [!info]- 一", "> 內容");
    expect(after(folds, ["> [!info]- 一二", "> 內容"], 0, 1, 1)).toEqual([0]);
    expect(after(toggleFold(folds, 0), ["> [!info]- 一二", "> 內容"], 0, 1, 1)).toEqual([]);
  });

  test("a - written while the note is open does not fold", () => {
    expect(after(open("> [!info] 一", "> 內容"), ["> [!info]- 一", "> 內容"], 0, 1, 1)).toEqual([]);
    expect(after(open("前"), ["前", "> [!info]- 一", "> 內容"], 0, 1, 3)).toEqual([]);
  });

  test("a callout that cannot fold any more is not folded, nor when it can again", () => {
    const folds = open("> [!info]- 一", "> 內容");
    const plain = foldsAfter(folds, note("> [!info] 一", "> 內容"), {
      from: 0,
      removed: 1,
      inserted: 1,
    });
    expect(foldedLines(plain)).toEqual([]);
    expect(after(plain, ["> [!info]- 一", "> 內容"], 0, 1, 1)).toEqual([]);
  });

  test("that make it no callout for a while bring it back as it was", () => {
    const folds = open("前", "> [!info]- 一", "> 內容", "```", "碼", "```");
    const inCode = foldsAfter(folds, note("```", "> [!info]- 一", "> 內容", "```", "碼", "```"), {
      from: 0,
      removed: 1,
      inserted: 1,
    });
    expect(foldedCalloutAround(inCode, 2)).toBeUndefined();
    expect(after(inCode, ["前", "> [!info]- 一", "> 內容", "```", "碼", "```"], 0, 1, 1)).toEqual([
      1,
    ]);
    const inQuote = foldsAfter(folds, note("> 引用", "> [!info]- 一", "> 內容"), {
      from: 0,
      removed: 1,
      inserted: 1,
    });
    expect(after(inQuote, ["> 引用", "", "> [!info]- 一", "> 內容"], 0, 1, 2)).toEqual([2]);
  });

  test("over several callouts match them by what they say", () => {
    const folds = open("> [!info]- 一", "> 內容", "", "> [!info]- 二", "> 內容");
    const lines = [
      "> [!info]- 二",
      "> 內容",
      "",
      "> [!info]- 新",
      "> 內容",
      "",
      "> [!info]- 一",
      "> 改了",
    ];
    expect(after(toggleFold(folds, 0), lines, 0, 5, 8)).toEqual([0]);
    expect(after(toggleFold(folds, 3), lines, 0, 5, 8)).toEqual([6]);
  });
});

describe("folds in a note that was changed outside", () => {
  test("follow their callouts past what changed, and a new - stays open", () => {
    const folds = open("前", "> [!info]- 一", "> 內容", "", "> [!info]- 二", "> 內容", "後");
    const changed = note(
      "前面",
      "多一行",
      "> [!info]- 一",
      "> 改過的內容",
      "",
      "> [!info]- 新的",
      "",
      "> [!info]- 二",
      "> 內容",
      "後",
    );
    expect(foldedLines(foldsAfter(toggleFold(folds, 4), changed))).toEqual([2]);
    expect(foldedLines(foldsAfter(folds, changed))).toEqual([2, 7]);
  });
});

describe("unfoldFor", () => {
  const folds = open("前", "> [!info]- 外", "> 內容", "> > [!tip]- 內", "> > 內容", "後");

  test("a caret in folded content unfolds every callout that hides it", () => {
    expect(foldedLines(unfoldFor(folds, caret(2, 3)))).toEqual([3]);
    expect(foldedLines(unfoldFor(folds, caret(4, 0)))).toEqual([]);
    expect(foldedLines(unfoldFor(folds, caret(3, 0)))).toEqual([3]);
  });

  test("a selection over all of the content leaves it folded, one ending in it does not", () => {
    const from = { line: 0, column: 0 };
    const to = (line: number, column: number) => ({ anchor: from, focus: { line, column } });
    expect(unfoldFor(folds, to(5, 1))).toBe(folds);
    expect(unfoldFor(folds, to(4, 6))).toBe(folds);
    expect(unfoldFor(folds, to(1, 5))).toBe(folds);
    expect(foldedLines(unfoldFor(folds, to(2, 3)))).toEqual([3]);
  });
});
