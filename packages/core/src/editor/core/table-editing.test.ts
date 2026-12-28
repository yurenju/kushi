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

  test("Enter on the last row leaves the table, with a line to go to if there is none", () => {
    expect(after(lines("| a |", "|---|", "| 一‸ |", "後"), enter)).toBe(
      lines("| a |", "|---|", "| 一 |", "‸後"),
    );
    expect(after(lines("| a |", "|---|", "| 一‸ |"), enter)).toBe(
      lines("| a |", "|---|", "| 一 |", "‸"),
    );
  });

  test("Shift+Enter does as Enter does", () => {
    expect(after(lines("| a‸ |", "|---|", "| 一 |"), { _tag: "InsertBreakInItem" })).toBe(
      lines("| a |", "|---|", "| 一‸ |"),
    );
  });

  test("Tab goes to the next cell, one not written too, and stays in the last", () => {
    const text = lines("| a‸ | b |", "|---|---|", "| 1 |");
    expect(after(text, tab)).toBe(lines("| a | b‸ |", "|---|---|", "| 1 |"));
    expect(after(text, tab, tab)).toBe(lines("| a | b |", "|---|---|", "| 1‸ |"));
    expect(after(text, tab, tab, tab)).toBe(lines("| a | b |", "|---|---|", "| 1 |+1‸"));
    expect(after(text, tab, tab, tab, tab)).toBe(lines("| a | b |", "|---|---|", "| 1 |+1‸"));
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
