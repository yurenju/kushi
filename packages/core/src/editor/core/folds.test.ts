import { describe, expect, test } from "vitest";
import {
  foldablesIn,
  foldAround,
  foldHeadings,
  foldsAfter,
  foldsOnOpening,
  hiddenBetween,
  type NoteFolds,
  sectionOf,
  toggleFold,
  unfoldAllIn,
  unfoldFor,
  unfoldSections,
  withSections,
} from "./folds.ts";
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
    const hiding = [0, 1, 2, 3, 4, 5].map((line) => foldAround(folds, line)?.from);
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
    expect(foldAround(inCode, 2)).toBeUndefined();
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

describe("folds of headings and list items", () => {
  const sections = (...lines: string[]) => withSections(open(...lines));
  const folded = (lines: string[], ...titles: number[]) =>
    titles.reduce(toggleFold, sections(...lines));
  const after = (folds: NoteFolds, lines: string[], ...change: [number, number, number]) => {
    const [from, removed, inserted] = change;
    return foldedLines(foldsAfter(folds, note(...lines), { from, removed, inserted }));
  };

  test("only fold where they are to, and with something under them", () => {
    expect(foldedLines(toggleFold(open("# A", "a"), 0))).toEqual([]);
    expect(foldedLines(folded(["# A", "a", "# B"], 0, 2))).toEqual([0]);
  });

  test("hide what is under them, the outermost first", () => {
    const folds = folded(["# A", "a", "## B", "- b", "  - c", "# D"], 2, 3);
    expect([0, 1, 2, 3, 4, 5].map((line) => foldAround(folds, line)?.from)).toEqual([
      undefined,
      undefined,
      undefined,
      2,
      2,
      undefined,
    ]);
    expect(foldedLines(unfoldFor(folds, caret(4, 0)))).toEqual([]);
    expect(foldedLines(unfoldFor(folds, caret(3, 0)))).toEqual([3]);
  });

  test("stay as the heading's text or level changes", () => {
    const folds = folded(["## A", "a", "### B", "b"], 0);
    expect(after(folds, ["## Ab", "a", "### B", "b"], 0, 1, 1)).toEqual([0]);
    expect(after(folds, ["#### A", "a", "### B", "b"], 0, 1, 1)).toEqual([0]);
  });

  test("stay as another device changes a heading and adds lines elsewhere", () => {
    const folds = folded(["## A", "a", "b", "## C", "c"], 0);
    const changed = (...lines: string[]) => foldedLines(foldsAfter(folds, note(...lines)));
    expect(changed("new", "", "## Ab", "a", "b", "## C", "c", "d")).toEqual([2]);
    // Another heading in its place, over other text, is new.
    expect(changed("new", "", "## Ab", "x", "## C", "c", "d")).toEqual([]);
  });

  test("go once there is nothing to fold, and do not come back with it", () => {
    const folds = folded(["# A", "a", "# B"], 0);
    const emptied = foldsAfter(folds, note("# A", "", "# B"), { from: 1, removed: 1, inserted: 1 });
    expect(foldedLines(emptied)).toEqual([]);
    expect(after(emptied, ["# A", "new", "# B"], 1, 1, 1)).toEqual([]);
    expect(after(folds, ["A", "a", "# B"], 0, 1, 1)).toEqual([]);
  });

  test("stay while the lines around make a heading code for a moment", () => {
    const folds = folded(["x", "# A", "a", "```", "c", "```"], 1);
    const inCode = foldsAfter(folds, note("```", "# A", "a", "```", "c", "```"), {
      from: 0,
      removed: 1,
      inserted: 1,
    });
    expect(foldAround(inCode, 2)).toBeUndefined();
    expect(after(inCode, ["x", "# A", "a", "```", "c", "```"], 0, 1, 1)).toEqual([1]);
  });

  test("stay with items indented, and renumbered after a new one", () => {
    const folds = folded(["1. a", "2. b", "   - c", "3. d", "   - e"], 1, 3);
    expect(after(folds, ["1. a", "2. new", "3. b", "   - c", "4. d", "   - e"], 1, 3, 4)).toEqual([
      2, 4,
    ]);
    const list = folded(["- a", "- b", "  - c"], 1);
    expect(after(list, ["- a", "  - b", "    - c"], 1, 2, 2)).toEqual([1]);
  });

  test("every heading folds, the small ones too, and all unfolds but callouts", () => {
    const folds = sections("# A", "a", "## B", "- b", "  - c", "> [!info]- d", "> e");
    const all = foldHeadings(folds);
    expect(foldedLines(all)).toEqual([0, 2, 5]);
    expect(foldedLines(unfoldSections(toggleFold(all, 3)))).toEqual([5]);
  });

  test("the section of a line is the innermost item or heading it is in", () => {
    const folds = sections("top", "# A", "a", "- b", "  - c", "- d", "# E", "", "> # F", "> f");
    const found = [0, 1, 2, 3, 4, 5, 6, 8].map((line) => sectionOf(folds, line)?.from);
    expect(found).toEqual([undefined, 1, 1, 3, 3, 1, 6, 6]);
  });
});

describe("a note embedded", () => {
  const LINES = ["# 一", "![[甲]]", "字 ![[甲]]", "- 項", "\t- ![[乙]]", "![[乙#節]]"];
  const embeds = (lines: readonly string[] = LINES) =>
    withSections(foldsOnOpening(parseNoteText(lines.join("\n"))));

  test("folds where it is drawn, and hides no line of the note", () => {
    const kinds = foldablesIn(embeds()).map(({ kind, from, to }) => [kind, from, to]);
    expect(kinds).toEqual([
      ["heading", 0, 5],
      ["embed", 1, 1],
      ["item", 3, 4],
      ["embed", 5, 5],
    ]);
    const folds = toggleFold(embeds(), 1);
    expect(foldedLines(folds)).toEqual([1]);
    expect(LINES.map((_, line) => foldAround(folds, line))).toEqual(LINES.map(() => undefined));
    expect(sectionOf(folds, 1)?.kind).toBe("embed");
    expect(sectionOf(folds, 2)?.kind).toBe("heading");
  });

  test("folding or unfolding all leaves it as it is", () => {
    const one = toggleFold(embeds(), 1);
    expect(foldedLines(foldHeadings(one))).toEqual([0, 1]);
    expect(foldedLines(foldHeadings(embeds()))).toEqual([0]);
    expect(foldedLines(unfoldSections(foldHeadings(one)))).toEqual([1]);
  });

  test("stays folded through a caret or a selection on it", () => {
    const folds = toggleFold(embeds(), 1);
    const selection = { anchor: { line: 0, column: 1 }, focus: { line: 2, column: 1 } };
    expect(unfoldFor(folds, selection)).toBe(folds);
    expect(unfoldAllIn(folds, selection)).toBe(folds);
  });

  test("stays folded as lines around it change, and as it names the note otherwise; another in its place is not", () => {
    const folds = toggleFold(embeds(), 5);
    const after = (lines: readonly string[]) =>
      foldedLines(foldsAfter(folds, parseNoteText(lines.join("\n"))));
    expect(after(["新的", ...LINES])).toEqual([6]);
    expect(after(LINES.with(5, "![[新名字#節]]"))).toEqual([5]);
    expect(after(LINES.with(5, "字"))).toEqual([]);
    expect(after(LINES.toSpliced(5, 1, "![[丙]]", "字"))).toEqual([]);
  });
});
