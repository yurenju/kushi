import { describe, expect, test } from "vitest";
import { panic } from "../../lib/result/index.ts";
import { describeTableRow, parseNoteText, tableAt, tablesOf } from "./index.ts";

/** The lines each table of a note of `lines` covers. */
const tables = (...lines: string[]) =>
  tablesOf(parseNoteText(lines.join("\n"))).map(({ from, to }) => [from, to]);

/** The text each cell of `row` draws, in a table of the columns `delimiter` has; `+` before one not written. */
const cellsIn = (row: string, delimiter = "|---|---|", caret?: number) => {
  const columns = delimiter.split("|").length - 2;
  const header = `|${" a |".repeat(columns)}`;
  const note = parseNoteText([header, delimiter, row].join("\n"));
  const table = tableAt(note, 2);
  if (table === undefined) return undefined;
  return describeTableRow(note, table, 2, caret).cells.map(
    ({ content, beyond }) =>
      (beyond === undefined ? "" : "+") + row.slice(content.from, content.to),
  );
};

/** The spans of the cells of `row` with their text, but for what is around the cells. */
const spansIn = (row: string) => {
  const note = parseNoteText(["| a | b |", "|---|---|", row].join("\n"));
  const table = tableAt(note, 2);
  if (table === undefined) return undefined;
  return describeTableRow(note, table, 2)
    .spans.filter(({ role }) => role !== "cell-mark")
    .map(({ from, to, role, styles }) => [row.slice(from, to), role, ...styles]);
};

describe("which lines are a table", () => {
  test("a header, a delimiter row and the rows right below", () => {
    expect(tables("前", "| a | b |", "|---|---|", "| 1 | 2 |", "| 3 | 4 |", "", "後")).toEqual([
      [1, 4],
    ]);
    expect(tables("| a |", "|---|")).toEqual([[0, 1]]);
  });

  test("every row starts with a |, after up to three spaces", () => {
    expect(tables("   | a |", " |---|", "  | 1 |")).toEqual([[0, 2]]);
    expect(tables("    | a |", "|---|")).toEqual([]);
    expect(tables("a | b", "---|---", "1 | 2")).toEqual([]);
    expect(tables("| a | b |", "---|---", "| 1 | 2 |")).toEqual([]);
  });

  test("text right below is not a row", () => {
    expect(tables("| a |", "|---|", "| 1 |", "文字", "| 2 |")).toEqual([[0, 2]]);
  });

  test("a delimiter row must have as many cells as the header", () => {
    expect(tables("| a | b |", "|---|", "| 1 | 2 |")).toEqual([]);
    expect(tables("| a |", "|---|---|")).toEqual([]);
    expect(tables("| a \\| b |", "|---|")).toEqual([[0, 1]]);
    expect(tables("| `a|b` |", "|---|")).toEqual([[0, 1]]);
  });

  test("the last | of a row may be left out", () => {
    expect(tables("| a | b", "| --- | ---", "| 1 | 2")).toEqual([[0, 2]]);
  });

  test("lines in a block or a list are no table", () => {
    expect(tables("```", "| a |", "|---|", "```")).toEqual([]);
    expect(tables("- | a |", "  |---|")).toEqual([]);
  });

  test("in a quote or a callout, a row starts after the >s", () => {
    expect(tables("> [!info] 標題", "> | a |", "> |---|", "> | 1 |", "> 後")).toEqual([[1, 3]]);
    expect(tables(">| a |", ">    | --- |", " >\t| 1 |")).toEqual([[0, 2]]);
    expect(tables(">     | a |", "> |---|")).toEqual([]);
    expect(tables("> - | a |", ">   |---|")).toEqual([]);
  });

  test("a table's rows all have as many >s, however those are written", () => {
    expect(tables("> > | a |", ">> |---|", "> >| 1 |")).toEqual([[0, 2]]);
    expect(tables("> | a |", "|---|")).toEqual([]);
    expect(tables("> | a |", "> |---|", "| 1 |")).toEqual([[0, 1]]);
    expect(tables("> | a |", "> |---|", "> > | b |", "> > |---|", "| c |", "|---|")).toEqual([
      [0, 1],
      [2, 3],
      [4, 5],
    ]);
  });

  test("the delimiter row aligns the columns", () => {
    const [table] = tablesOf(parseNoteText("| a | b | c | d |\n|---|:--|:-:|--:|"));
    expect(table?.alignments).toEqual([undefined, "left", "center", "right"]);
  });

  test("a second delimiter row is a row of the first table", () => {
    expect(tables("| a |", "|---|", "|---|", "| 1 |")).toEqual([[0, 3]]);
  });
});

describe("the cells of a row", () => {
  test("draw their text without the spaces around it", () => {
    expect(cellsIn("|  一  |二|")).toEqual(["一", "二"]);
    expect(cellsIn("| 一 |  |")).toEqual(["一", ""]);
  });

  test("the >s of a quoted row are around its cells", () => {
    const rows = ["> > | 一 | 二 |", ">>|"];
    const note = parseNoteText(["> > | a | b |", "> > |---|---|", ...rows].join("\n"));
    const table = tableAt(note, 2) ?? panic("no table");
    const drawn = rows.map((row, index) =>
      describeTableRow(note, table, index + 2)
        .spans.filter(({ role }) => role !== "cell-mark")
        .map(({ from, to }) => row.slice(from, to)),
    );
    expect(drawn).toEqual([["一", "二"], []]);
  });

  test("a row with fewer cells than the header is filled up", () => {
    expect(cellsIn("| 一 |")).toEqual(["一", "+"]);
    expect(cellsIn("|")).toEqual(["+", "+"]);
  });

  test("a row with more shows them all", () => {
    expect(cellsIn("| 一 | 二 | 三 |")).toEqual(["一", "二", "三"]);
  });

  test("an escaped |, one in code and one in a link's source are in a cell", () => {
    expect(cellsIn("| 一 \\| 二 | `a|b` |")).toEqual(["一 \\| 二", "`a|b`"]);
    expect(cellsIn("| [一](a|b.md) | 二 |")).toEqual(["[一](a|b.md)", "二"]);
  });

  test("a | in code or a link's source is in its cell in a row with fewer cells too", () => {
    expect(cellsIn("| `a|b` |")).toEqual(["`a|b`", "+"]);
    expect(cellsIn("| [[筆記|別名]] |")).toEqual(["[[筆記|別名]]", "+"]);
    expect(tables("| `a|b` |", "|---|---|")).toEqual([]);
  });

  test("a bare URL's address is without the \\ of its \\|", () => {
    const row = "| https://example.com/?q=a\\|b | 二 |";
    const note = parseNoteText(["| a | b |", "|---|---|", row].join("\n"));
    const table = tableAt(note, 2) ?? panic("no table");
    const { link } =
      describeTableRow(note, table, 2).spans.find((span) => span.link !== undefined) ?? {};
    expect(link).toMatchObject({ url: "https://example.com/?q=a|b" });
  });

  test("a ` typed in one cell does not take in the next", () => {
    expect(cellsIn("| `一 | 二` |")).toEqual(["`一", "二`"]);
  });

  test("the space typed after a cell's text is drawn while the caret is after it", () => {
    expect(cellsIn("| 一  | 二 |", undefined, 4)).toEqual(["一 ", "二"]);
    expect(cellsIn("| 一  | 二 |", undefined, 3)).toEqual(["一", "二"]);
  });

  test("have the inline styles of any text, each on its own", () => {
    expect(spansIn("| **一** | **二 |")).toEqual([
      ["**", "inline-mark", "strong"],
      ["一", "text", "strong"],
      ["**", "inline-mark", "strong"],
      ["**二", "text"],
    ]);
  });

  test("a <br> is a line break, but not in code", () => {
    expect(spansIn("| 一<br>二<BR />三 | `<br>` |")?.map(([text, role]) => [text, role])).toEqual([
      ["一", "text"],
      ["<br>", "cell-break"],
      ["二", "text"],
      ["<BR />", "cell-break"],
      ["三", "text"],
      ["`", "inline-mark"],
      ["<br>", "text"],
      ["`", "inline-mark"],
    ]);
  });

  test("the \\ of a \\| is not drawn, in code neither", () => {
    expect(spansIn("| 一\\|二 | `a\\|b` |")?.map(([text, role]) => [text, role])).toEqual([
      ["一", "text"],
      ["\\", "cell-escape"],
      ["|二", "text"],
      ["`", "inline-mark"],
      ["a", "text"],
      ["\\", "cell-escape"],
      ["|b", "text"],
      ["`", "inline-mark"],
    ]);
  });

  test("the spans cover the whole line, in order", () => {
    const rows = ["  | 一 |  | **二** 三<br> | 四", "|", "| a |b", "|||", "| [[x\\|y]] |"];
    for (const row of [...rows, ...rows.map((each) => `> ${each}`)]) {
      const quote = row.startsWith(">") ? "> " : "";
      const note = parseNoteText([`${quote}| a | b |`, `${quote}|---|---|`, row].join("\n"));
      const table = tableAt(note, 2);
      const spans = table === undefined ? [] : describeTableRow(note, table, 2).spans;
      expect(spans.map(({ from, to }) => row.slice(from, to)).join("")).toBe(row);
    }
  });
});
