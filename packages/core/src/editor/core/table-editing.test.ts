import { describe, expect, test } from "vitest";
import {
  applyEditIntent,
  type EditIntent,
  indentsItems,
  selectedText,
  stepInTables,
  tablesOf,
} from "./index.ts";
import { shown, stateShown } from "./table-testing.ts";

const lines = (...each: string[]) => each.join("\n");

/** What `intent` makes of the note `text`, its tables drawn as tables (see `stateShown`). */
const after = (text: string, ...intents: EditIntent[]) =>
  shown(
    intents.reduce(
      (state, intent) => applyEditIntent(state, intent, tablesOf(state.note)).state,
      stateShown(text),
    ),
  );

const type = (text: string): EditIntent => ({ _tag: "InsertText", text });
const paste = (text: string): EditIntent => ({ _tag: "Paste", text });
const enter: EditIntent = { _tag: "InsertLineBreak" };
const tab: EditIntent = { _tag: "IndentItem" };
const shiftTab: EditIntent = { _tag: "OutdentItem" };
const backspace: EditIntent = { _tag: "DeleteBackward" };
const del: EditIntent = { _tag: "DeleteForward" };
const cut: EditIntent = { _tag: "DeleteSelection" };

/** A table with `row` as its only body row. */
const withRow = (row: string) => lines("| a | b |", "|---|---|", row);

describe("typing in a cell", () => {
  test("goes where the caret is, the rest of the row as it was", () => {
    expect(after(withRow("|  一‸   |二|"), type("二"))).toBe(withRow("|  一二‸   |二|"));
  });

  test("in an empty cell leaves a space on each side", () => {
    expect(after(withRow("| ‸| 二 |"), type("x"))).toBe(withRow("| x‸ | 二 |"));
    expect(after(withRow("|‸| 二 |"), type("x"))).toBe(withRow("| x‸ | 二 |"));
    expect(after(withRow("| ‸    | 二 |"), type("x"))).toBe(withRow("| x‸    | 二 |"));
  });

  test("in a cell the row does not have writes it, and those before it", () => {
    const table = (row: string) => lines("| a | b | c |", "|---|---|---|", row);
    expect(after(table("| 一 |+2‸"), type("x"))).toBe(table("| 一 |  | x‸ |"));
    expect(after(table("| 一+1‸"), type("x"))).toBe(table("| 一 | x‸ |"));
    expect(after(table("|+1‸"), type("x"))).toBe(table("| x‸ |"));
  });

  test("a | is written as \\|", () => {
    expect(after(withRow("| 一‸ | 二 |"), type("|"))).toBe(withRow("| 一\\|‸ | 二 |"));
    expect(after(withRow("| `一‸` | 二 |"), type("|"))).toBe(withRow("| `一\\|‸` | 二 |"));
  });

  test("a \\ never escapes the | after the cell", () => {
    expect(after(withRow("|一‸|二|"), type("\\"))).toBe(withRow("|一\\‸ |二|"));
  });

  test("taking the ` off code with a | in it keeps the | in the cell", () => {
    expect(after(withRow("| `a|b`‸ | 二 |"), backspace)).toBe(withRow("| `a\\|b‸ | 二 |"));
  });

  test("a ` or a [ that could pair up with one in another cell changes no other cell", () => {
    expect(after(withRow("| `c`‸ | `x|y` |"), backspace)).toBe(withRow("| `c‸ | `x\\|y` |"));
    expect(after(withRow("| `c`‸ | `x|y` |"), backspace, type("`"))).toBe(
      withRow("| `c`‸ | `x\\|y` |"),
    );
    expect(after(withRow("| ‸ | `x|y` |"), type("`"), type("c"), type("`"))).toBe(
      withRow("| `c`‸ | `x\\|y` |"),
    );
    expect(after(withRow("|`c`‸|`x`|"), backspace, type("`"))).toBe(withRow("| `c`‸ | `x` |"));
    expect(after(withRow("| `x|y` |+1‸"), type("`"))).toBe(withRow("| `x|y` | `‸ |"));
  });

  test("a space after the text is kept, and more can follow", () => {
    expect(after(withRow("| 一‸ | 二 |"), type(" "), type("x"))).toBe(withRow("| 一 x‸ | 二 |"));
  });
});

describe("pasting in a cell", () => {
  test("escapes each | and makes each line break a space", () => {
    expect(after(withRow("| 一‸ | 二 |"), paste("a | b\r\n  c\n"))).toBe(
      withRow("| 一a \\| b c‸ | 二 |"),
    );
  });

  test("a URL over a cell's text links it", () => {
    expect(after(withRow("| «一‸ | 二 |"), paste("https://example.com/a|b"))).toBe(
      withRow("| [一](https://example.com/a\\|b)‸ | 二 |"),
    );
  });

  test("a URL over more than one cell replaces their text", () => {
    expect(after(withRow("| «一 | 二‸ |"), paste("https://example.com"))).toBe(
      withRow("| https://example.com‸ |  |"),
    );
  });

  test("a link suggestion is escaped too, and only the name is replaced", () => {
    expect(after(withRow("| [[一‸ | 二 |"), { _tag: "CompleteLink", text: "筆記" })).toBe(
      withRow("| [[筆記]]‸ | 二 |"),
    );
    expect(after(withRow("| [[一‸\\|名]] | 二 |"), { _tag: "CompleteLink", text: "筆記" })).toBe(
      withRow("| [[筆記\\|名]]‸ | 二 |"),
    );
    const called = { _tag: "CompleteLink", text: "content", title: "投稿" } as const;
    expect(after(withRow("| [[一‸ | 二 |"), called)).toBe(withRow("| [[content\\|投稿]]‸ | 二 |"));
  });
});

describe("Backspace and Delete in a cell", () => {
  test("take one character, a <br> or a \\| whole", () => {
    expect(after(withRow("| 一二‸ | 二 |"), backspace)).toBe(withRow("| 一‸ | 二 |"));
    expect(after(withRow("| 一<br>‸二 | 二 |"), backspace)).toBe(withRow("| 一‸二 | 二 |"));
    expect(after(withRow("| 一‸<br />二 | 二 |"), del)).toBe(withRow("| 一‸二 | 二 |"));
    expect(after(withRow("| 一\\|‸ | 二 |"), backspace)).toBe(withRow("| 一‸ | 二 |"));
  });

  test("do nothing at the cell's edges", () => {
    const start = withRow("| 一 | ‸二 |");
    expect(after(start, backspace)).toBe(start);
    const end = withRow("| 一‸ | 二 |");
    expect(after(end, del)).toBe(end);
    const header = lines("前", "| ‸a |", "|---|");
    expect(after(header, backspace)).toBe(header);
    const last = lines("| a |", "|---|", "| 一‸ |", "後");
    expect(after(last, del)).toBe(last);
  });

  test("a last cell without a | after it stays a cell when emptied", () => {
    expect(after(lines("| a | b‸", "|---|---|"), backspace)).toBe(lines("| a | ‸|", "|---|---|"));
  });
});

describe("Backspace and Delete beside a table", () => {
  const table = lines("| a |", "|---|", "| 一 |");

  test("Backspace on the line after takes it away when blank, and else goes into the last cell", () => {
    expect(after(lines(table, "‸", "後"), backspace)).toBe(
      lines("| a |", "|---|", "| 一‸ |", "後"),
    );
    expect(after(lines(table, "‸後"), backspace)).toBe(lines("| a |", "|---|", "| 一‸ |", "後"));
  });

  test("Delete on the line before takes it away when blank, and else does nothing", () => {
    expect(after(lines("前", "‸", table), del)).toBe(lines("前", "| ‸a |", "|---|", "| 一 |"));
    expect(after(lines("前‸", table), del)).toBe(lines("前‸", table));
  });

  test("the blank line between two tables stays", () => {
    expect(after(lines(table, "‸", table), backspace)).toBe(
      lines("| a |", "|---|", "| 一‸ |", "", table),
    );
    expect(after(lines(table, "‸", table), del)).toBe(lines(table, "‸", table));
  });
});

describe("Enter and Tab in a table", () => {
  test("Enter goes to the same column of the next row, past the delimiter row", () => {
    expect(after(lines("| a | b‸ |", "|---|---|", "| 1 | 2 |"), enter)).toBe(
      lines("| a | b |", "|---|---|", "| 1 | 2‸ |"),
    );
  });

  test("Enter on the last row adds one, the caret in the same column", () => {
    expect(after(lines("| a | b |", "|---|---|", "| 1 | 2‸ |", "後"), enter)).toBe(
      lines("| a | b |", "|---|---|", "| 1 | 2 |", "|  | ‸ |", "後"),
    );
    expect(after(lines("| a‸ | b |", "|---|---|"), enter)).toBe(
      lines("| a | b |", "|---|---|", "| ‸ |  |"),
    );
    // Not as many as a row with too many cells has.
    expect(after(lines("| a |", "|---|", "| 1 | 2‸ |"), enter)).toBe(
      lines("| a |", "|---|", "| 1 | 2 |", "| ‸ |"),
    );
  });

  test("Enter on a last row that is empty takes it away and leaves the table", () => {
    const table = lines("| a | b |", "|---|---|", "| 1 | 2 |");
    expect(after(lines(table, "|  | ‸ |", "後"), enter)).toBe(lines(table, "‸後"));
    expect(after(lines(table, "| +1‸", "後"), enter)).toBe(lines(table, "‸後"));
    // Nothing after the table: a line for the caret to go to.
    expect(after(lines(table, "|  | ‸ |"), enter)).toBe(lines(table, "‸"));
    expect(after(lines("| a |", "|---|", "| ‸ |"), enter)).toBe(lines("| a |", "|---|", "‸"));
  });

  test("Enter on an empty row that is not the last goes on, and an empty header is no row to take away", () => {
    expect(after(lines("| a |", "|---|", "| ‸ |", "| 1 |"), enter)).toBe(
      lines("| a |", "|---|", "|  |", "| 1‸ |"),
    );
    expect(after(lines("| ‸ |", "|---|"), enter)).toBe(lines("|  |", "|---|", "| ‸ |"));
  });

  test("Shift+Enter breaks the line in the cell, in place of what is selected", () => {
    const shiftEnter: EditIntent = { _tag: "InsertBreakInItem" };
    expect(after(withRow("| 一‸二 | 三 |"), shiftEnter)).toBe(withRow("| 一<br>‸二 | 三 |"));
    expect(after(withRow("| 一«二‸ | 三 |"), shiftEnter)).toBe(withRow("| 一<br>‸ | 三 |"));
    expect(after(withRow("| ‸ | 三 |"), shiftEnter)).toBe(withRow("| <br>‸ | 三 |"));
    expect(after(withRow("| 一 |+1‸"), shiftEnter)).toBe(withRow("| 一 | <br>‸ |"));
  });

  test("Tab goes to the next cell, one not written too, and adds a row after the last", () => {
    const text = lines("| a‸ | b |", "|---|---|", "| 1 |");
    expect(after(text, tab)).toBe(lines("| a | b‸ |", "|---|---|", "| 1 |"));
    expect(after(text, tab, tab)).toBe(lines("| a | b |", "|---|---|", "| 1‸ |"));
    expect(after(text, tab, tab, tab)).toBe(lines("| a | b |", "|---|---|", "| 1 |+1‸"));
    expect(after(text, tab, tab, tab, tab)).toBe(
      lines("| a | b |", "|---|---|", "| 1 |", "| ‸ |  |"),
    );
  });

  test("a row added is indented as the one before it, and has the note's line ending", () => {
    expect(after("  | a |\r\n  |---|\r\n  | 1‸ |", tab)).toBe(
      "  | a |\r\n  |---|\r\n  | 1 |\r\n  | ‸ |",
    );
    // The row before keeps its own.
    expect(after("| a |\r\n|---|\r\n| 1 |\r\n| ‸ |\n後\r\n", enter)).toBe(
      "| a |\r\n|---|\r\n| 1 |\r\n‸後\r\n",
    );
  });

  test("Shift+Tab goes to the cell before, and stays in the first", () => {
    const text = lines("| a | b |", "|---|---|", "| 1‸ | 2 |");
    expect(after(text, shiftTab)).toBe(lines("| a | b‸ |", "|---|---|", "| 1 | 2 |"));
    expect(after(text, shiftTab, shiftTab, shiftTab)).toBe(
      lines("| a‸ | b |", "|---|---|", "| 1 | 2 |"),
    );
  });

  test("Tab is the editor's in a table drawn as one", () => {
    const state = stateShown(lines("| a‸ |", "|---|"));
    expect(indentsItems(state, tablesOf(state.note))).toBe(true);
    expect(indentsItems(state)).toBe(false);
  });
});

describe("Backspace in an empty row", () => {
  test("takes the row away, to the same column of the row above", () => {
    expect(after(lines("| a | b |", "|---|---|", "| 1 | 2 |", "|  | ‸ |", "後"), backspace)).toBe(
      lines("| a | b |", "|---|---|", "| 1 | 2‸ |", "後"),
    );
    expect(after(lines("| a | b |", "|---|---|", "|  | ‸ |", "| 1 | 2 |"), backspace)).toBe(
      lines("| a | b‸ |", "|---|---|", "| 1 | 2 |"),
    );
    expect(after(lines("| a | b |", "|---|---|", "|+1‸"), backspace)).toBe(
      lines("| a‸ | b |", "|---|---|"),
    );
  });

  test("takes a space typed in it first", () => {
    expect(after(withRow("| ‸ |  |"), type(" "), backspace)).toBe(withRow("| ‸ |  |"));
  });

  test("does nothing in the header, or while another cell has text; nor does Delete", () => {
    const header = lines("| ‸ |  |", "|---|---|", "| 1 | 2 |");
    expect(after(header, backspace)).toBe(header);
    const half = withRow("| ‸ | 二 |");
    expect(after(half, backspace)).toBe(half);
    const empty = withRow("| ‸ |  |");
    expect(after(empty, del)).toBe(empty);
  });
});

describe("Enter after a header row typed", () => {
  test("makes a table of it, the caret in the first cell of an empty row", () => {
    expect(after("| 名稱 | 價格 |‸", enter)).toBe(
      lines("| 名稱 | 價格 |", "| --- | --- |", "| ‸ |  |"),
    );
    expect(after(lines("前", "|a|‸", "後"), enter)).toBe(
      lines("前", "|a|", "| --- |", "| ‸ |", "後"),
    );
    expect(after("  | a \\| b | `c|d` |  ‸\r\n後", enter)).toBe(
      "  | a \\| b | `c|d` |  \r\n  | --- | --- |\r\n  | ‸ |  |\r\n後",
    );
  });

  test("does only what it does anywhere else when the line is no whole header, or the caret not at its end", () => {
    const broken = (text: string) => after(text, enter);
    expect(broken("| a | b‸")).toBe(lines("| a | b", "‸"));
    expect(broken("|‸")).toBe(lines("|", "‸"));
    expect(broken("a | b |‸")).toBe(lines("a | b |", "‸"));
    expect(broken("| a | b \\|‸")).toBe(lines("| a | b \\|", "‸"));
    expect(broken("| a |‸ b |")).toBe(lines("| a |", "‸ b |"));
    expect(broken("|---|---|‸")).toBe(lines("|---|---|", "‸"));
    expect(broken(lines("```", "| a |‸", "```"))).toBe(lines("```", "| a |", "‸", "```"));
  });

  test("adds no delimiter row where one is", () => {
    expect(after(lines("| a | b |‸", "|---|"), enter)).toBe(lines("| a | b |", "‸", "|---|"));
  });

  test("takes in rows typed below it, but no table", () => {
    expect(after(lines("| a |‸", "| 1 |"), enter)).toBe(
      lines("| a |", "| --- |", "| ‸ |", "| 1 |"),
    );
    expect(after(lines("| a |‸", "| b |", "|---|"), enter)).toBe(
      lines("| a |", "| --- |", "| ‸ |", "", "| b |", "|---|"),
    );
  });

  test("keeps apart from a table further down in the same run of rows", () => {
    const table = lines("| b |", "|---|", "| 1 |");
    expect(after(lines("| a |‸", "| x |", table), enter)).toBe(
      lines("| a |", "| --- |", "| ‸ |", "", "| x |", table),
    );
  });

  test("does nothing of the kind below a delimiter row that does not fit its header", () => {
    const rows = lines("| a | b | c |", "|---|---|", "| 1 | 2 |");
    expect(after(`${rows}‸`, enter)).toBe(lines(rows, "‸"));
  });

  test("in a table shown as source, a row is a line as any other", () => {
    const state = stateShown(lines("| a |", "|---|", "| 1 |‸"));
    expect(shown(applyEditIntent(state, enter, []).state)).toBe(
      lines("| a |", "|---|", "| 1 |", "‸"),
    );
  });
});

describe("deleting a selection", () => {
  const table = lines("| a | b |", "|---|---|", "| 一 | 二 |");

  test("across cells clears what is selected in each, not the rows", () => {
    expect(after(lines("| a | b«c |", "|---|---|", "| 一 | 二‸三 |"), cut)).toBe(
      lines("| a | b‸ |", "|---|---|", "|  | 三 |"),
    );
    expect(after(lines("| «a | b |", "|---|---|", "| 一 | 二‸ |"), backspace)).toBe(
      lines("| ‸ |  |", "|---|---|", "|  |  |"),
    );
  });

  test("clearing the ` of code leaves the other cells as they were", () => {
    const three = (row: string) => lines("| a | b | c |", "|---|---|---|", row);
    expect(after(three("| `一«` | 二‸ | `x|y` |"), cut)).toBe(three("| `一‸ |  | `x\\|y` |"));
  });

  test("typing over it writes in its first cell", () => {
    expect(after(withRow("| 一«二 | 三‸四 |"), type("x"))).toBe(withRow("| 一x‸ | 四 |"));
  });

  test("with a whole table and text outside takes the table away", () => {
    expect(after(lines("前«文", table, "後‸文"), cut)).toBe("前‸文");
    expect(after(lines("前«文", "| a | b |", "|---|---|", "| 一 | 二‸ |", "後"), cut)).toBe(
      lines("前‸", "後"),
    );
  });

  test("with part of a table and text outside clears the cells of that part", () => {
    expect(after(lines("前«文", "| a | b |", "|---|---|", "| 一 | ‸二 |"), cut)).toBe(
      lines("前‸", "|  |  |", "|---|---|", "|  | 二 |"),
    );
    expect(after(lines("| a | b |", "|---|---|", "| 一 | «二 |", "中", "後‸文"), cut)).toBe(
      lines("| a | b |", "|---|---|", "| 一 | ‸ |", "文"),
    );
  });

  test("from one table into another keeps a line between them", () => {
    expect(after(lines("| a |", "|---|", "| 一«二 |", "中", "", "| b‸c |", "|---|"), cut)).toBe(
      lines("| a |", "|---|", "| 一‸ |", "", "| c |", "|---|"),
    );
  });

  test("a line left starting with | is not taken in as a row", () => {
    expect(after(lines("| a |", "|---|", "| 一« |", "中‸| 文"), cut)).toBe(
      lines("| a |", "|---|", "| 一‸ |", "", "| 文"),
    );
  });
});

describe("copying", () => {
  const copied = (text: string) => {
    const state = stateShown(text);
    return selectedText(state, tablesOf(state.note));
  };

  test("within a cell gives its text", () => {
    expect(copied(withRow("| «**一**‸ | 二 |"))).toBe("**一**");
  });

  test("whole rows have the |s around them", () => {
    expect(copied(lines("| «a | b |", "|---|---|", "| 一 | 二‸ |"))).toBe(
      lines("| a | b |", "|---|---|", "| 一 | 二 |"),
    );
    expect(copied(withRow("| 一« | 二‸ |"))).toBe(" | 二 |");
  });
});

describe("ArrowLeft and ArrowRight", () => {
  /** Every place the caret stops at, from the start of `text`, going `direction` `times` times. */
  const steps = (text: string, direction: "backward" | "forward", times: number) => {
    const { note, selection } = stateShown(text);
    let { focus } = selection;
    return Array.from({ length: times }, () => {
      const next = stepInTables(note, tablesOf(note), focus, direction);
      if (next === undefined) return undefined;
      focus = next;
      return shown({ note, selection: { anchor: next, focus: next } }).split("\n")[next.line];
    });
  };

  test("stop once at each place, cell by cell, in and out of the table", () => {
    const text = lines("前‸", "| a |  |", "|---|---|", "| 一<br>\\|2 |", "後");
    expect(steps(text, "forward", 9)).toEqual([
      "| ‸a |  |",
      "| a‸ |  |",
      "| a | ‸ |",
      "| ‸一<br>\\|2 |",
      "| 一‸<br>\\|2 |",
      "| 一<br>‸\\|2 |",
      "| 一<br>\\|‸2 |",
      "| 一<br>\\|2‸ |",
      "| 一<br>\\|2 |+1‸",
    ]);
    expect(steps(lines("| a |", "|---|", "| 一 |", "‸後"), "backward", 5)).toEqual([
      "| 一‸ |",
      "| ‸一 |",
      "| a‸ |",
      "| ‸a |",
      "| ‸a |",
    ]);
  });

  test("elsewhere are the browser's", () => {
    expect(steps(lines("‸前文", "| a |", "|---|"), "forward", 1)).toEqual([undefined]);
  });
});

describe("in a quote or a callout", () => {
  const table = lines("> | a | b |", "> |---|---|", "> | 1 | 2 |");

  test("typing changes the cell alone, the >s staying before the row", () => {
    expect(after(lines("> | a |", "> |---|", "> | ‸ |"), type("x"))).toBe(
      lines("> | a |", "> |---|", "> | x‸ |"),
    );
    expect(after(lines("> > | a | b |", ">>|---|---|", ">>|+2‸"), type("x"))).toBe(
      lines("> > | a | b |", ">>|---|---|", ">>|  | x‸ |"),
    );
    // Written anew, so as not to pair up with the ` of the other cell.
    expect(after(lines("> | a | b |", "> |---|---|", "> | `c`‸ | `x|y` |"), backspace)).toBe(
      lines("> | a | b |", "> |---|---|", "> | `c‸ | `x\\|y` |"),
    );
  });

  test("a row added has the >s and the spaces of the one before it", () => {
    for (const quote of ["> ", ">", "> > ", ">>  "]) {
      const rows = lines(`${quote}| a |`, `${quote}|---|`, `${quote}| 1`);
      const added = lines(`${rows} |`, `${quote}| ‸ |`);
      expect(after(`${rows}‸ |`, enter)).toBe(added);
      expect(after(`${rows}‸ |`, tab)).toBe(added);
    }
  });

  test("Enter on an empty last row leaves the table, not the quote", () => {
    const left = (rest: string[]) => after(lines(table, "> |  | ‸ |", ...rest), enter);
    expect(left(["> 後"])).toBe(lines(table, "> ‸後"));
    expect(left([])).toBe(lines(table, "> ‸"));
    expect(left(["", "後"])).toBe(lines(table, "> ‸", "", "後"));
    // An empty line of a quote is left as any other.
    expect(after(lines(table, "> |  | ‸ |", "", "後"), enter, enter)).toBe(
      lines(table, "‸", "", "後"),
    );
  });

  test("Enter on an empty last row above a quote or a callout does not go into that", () => {
    expect(after(lines("| a |", "|---|", "| ‸ |", "> [!info] 標題"), enter)).toBe(
      lines("| a |", "|---|", "‸", "> [!info] 標題"),
    );
    expect(after(lines("> | a |", "> |---|", "> | ‸ |", "> > 引用"), enter)).toBe(
      lines("> | a |", "> |---|", "> ‸", "> > 引用"),
    );
  });

  test("Enter over a selection that reaches it goes on with the quote", () => {
    expect(after(lines("> 前«文", "> | a |", "> |---|", "> | 1‸2 |", "> 後"), enter)).toBe(
      lines("> 前", "> ‸", "> |  |", "> |---|", "> | 2 |", "> 後"),
    );
    expect(after(lines("> | «a |", "> |---|", "> | 1 |", "> 後‸文"), enter)).toBe(
      lines("> ", "> ‸文"),
    );
    expect(after(lines("> | a |", "> |---|", "> | 1«2 |", "> 後‸文"), enter)).toBe(
      lines("> | a |", "> |---|", "> | 1‸ |", "> 文"),
    );
    // As in a list.
    expect(after(lines("- 前«文", "| a |", "|---|", "| 1‸2 |"), enter)).toBe(
      lines("- 前", "- ‸", "|  |", "|---|", "| 2 |"),
    );
  });

  test("Backspace takes an empty row away", () => {
    expect(after(lines(table, "> |  | ‸ |", "> 後"), backspace)).toBe(
      lines("> | a | b |", "> |---|---|", "> | 1 | 2‸ |", "> 後"),
    );
  });

  test("Enter after a header row makes a table, each row with the same >s", () => {
    expect(after(lines("> [!info] 標題", "> | 名稱 | 價格 |‸"), enter)).toBe(
      lines("> [!info] 標題", "> | 名稱 | 價格 |", "> | --- | --- |", "> | ‸ |  |"),
    );
    expect(after(">>| a |‸\r\n後", enter)).toBe(">>| a |\r\n>>| --- |\r\n>>| ‸ |\r\n後");
    expect(after("> - | a |‸", enter)).toBe(lines("> - | a |", "> - ‸"));
  });

  test("a table is made whatever rows with other >s are beside it", () => {
    expect(after(lines("| x |", "|---|", "> | a |‸", "|---|"), enter)).toBe(
      lines("| x |", "|---|", "> | a |", "> | --- |", "> | ‸ |", "|---|"),
    );
  });

  test("a table made is kept apart from one below by an empty line of the quote", () => {
    const below = lines("> | b |", "> |---|");
    expect(after(lines("> | a |‸", below), enter)).toBe(
      lines("> | a |", "> | --- |", "> | ‸ |", ">", below),
    );
  });

  test("Delete on an empty line before it takes that away", () => {
    expect(after(lines("> 前", "> ‸", "> | a |", "> |---|"), del)).toBe(
      lines("> 前", "> | ‸a |", "> |---|"),
    );
    const parted = lines(table, "> ‸", table);
    expect(after(parted, del)).toBe(parted);
  });

  test("deleting from a cell to the text after leaves that its >s", () => {
    expect(after(lines("> | a |", "> |---|", "> | 一«二 |", "> 前‸後"), cut)).toBe(
      lines("> | a |", "> |---|", "> | 一‸ |", "> 後"),
    );
    expect(after(lines("> | a |", "> |---|", "> | 一«二 |", "> 前‸| 後 |"), cut)).toBe(
      lines("> | a |", "> |---|", "> | 一‸ |", ">", "> | 後 |"),
    );
    // With other >s it is no row of the table.
    expect(after(lines("> | a |", "> |---|", "> | 一«二 |", "前‸| 後 |"), cut)).toBe(
      lines("> | a |", "> |---|", "> | 一‸ |", "| 後 |"),
    );
  });

  test("deleting all of it with text after leaves one line of the quote", () => {
    const whole = lines("> | «a |", "> |---|", "> | 一 |");
    expect(after(lines("> 前", whole, "> 中‸後"), cut)).toBe(lines("> 前", "> ‸後"));
    expect(after(lines("> 前", whole, "> 中‸後"), type("x"))).toBe(lines("> 前", "> x‸後"));
    // Up to the line after, that stays as it is.
    expect(after(lines("> 前", whole, "‸後"), cut)).toBe(lines("> 前", "‸後"));
  });

  test("a selection over two tables right below each other clears their cells", () => {
    expect(after(lines("| a |", "|---|", "| 一«二 |", "> | b‸c |", "> |---|"), cut)).toBe(
      lines("| a |", "|---|", "| 一‸ |", "> | c |", "> |---|"),
    );
  });

  test("← and → go from one table to another right below it", () => {
    const { note, selection } = stateShown(lines("| a |", "|---|", "> | ‸b |", "> |---|"));
    const from = stepInTables(note, tablesOf(note), selection.focus, "backward");
    expect(from).toEqual({ line: 0, column: 3 });
    expect(stepInTables(note, tablesOf(note), from ?? selection.focus, "forward")).toEqual(
      selection.focus,
    );
  });
});
