import { describe, expect, test } from "vitest";
import { panic } from "../../lib/result/index.ts";
import {
  applyEditIntent,
  createState,
  type EditorState,
  editKindOf,
  emptyHistory,
  recordEdit,
  redo,
  serializeNoteText,
  tablesOf,
  undo,
} from "./index.ts";
import { stateShown } from "./table-testing.ts";

const lines = (...each: string[]) => each.join("\n");

/** `state` as `stateShown` takes it: `«` the selection's anchor and `‸` its focus. */
const shown = ({ note, selection: { anchor, focus } }: EditorState): string => {
  const texts = note.lines.map(({ text }) => text);
  const marks = [
    { ...focus, sign: "‸" },
    { ...anchor, sign: "«" },
  ].toSorted((a, b) => b.line - a.line || b.column - a.column);
  for (const { line, column, sign } of marks) {
    const text = texts[line] ?? "";
    texts[line] = text.slice(0, column) + sign + text.slice(column);
  }
  return texts.join("\n");
};

const typed = (state: EditorState, text: string) =>
  applyEditIntent(state, { _tag: "InsertText", text, typed: true }, tablesOf(state.note));

/** The note `text` after each of `texts` is typed. */
const after = (text: string, ...texts: string[]) =>
  shown(texts.reduce((state, each) => typed(state, each).state, stateShown(text)));

describe("typing a symbol over selected text", () => {
  test.each([
    ["「", "「«測試‸」", "「「«測試‸」」"],
    ["『", "[«測試‸]", "[[«測試‸]]"],
    ["[", "[«測試‸]", "[[«測試‸]]"],
    ["［", "[«測試‸]", "[[«測試‸]]"],
    ["【", "[«測試‸]", "[[«測試‸]]"],
    ["*", "*«測試‸*", "**«測試‸**"],
    ["＊", "*«測試‸*", "**«測試‸**"],
    ["~", "~«測試‸~", "~~«測試‸~~"],
    ["～", "~«測試‸~", "~~«測試‸~~"],
    ["=", "=«測試‸=", "==«測試‸=="],
    ["＝", "=«測試‸=", "==«測試‸=="],
    ["`", "`«測試‸`", "``«測試‸``"],
    ["｀", "`«測試‸`", "``«測試‸``"],
  ])("%s goes on both sides, the text staying selected", (symbol, once, twice) => {
    expect(after("前«測試‸後", symbol)).toBe(`前${once}後`);
    expect(after("前«測試‸後", symbol, symbol)).toBe(`前${twice}後`);
    expect(after("前«測試‸後", symbol + symbol)).toBe(`前${twice}後`);
  });

  test("a selection made backwards stays so", () => {
    expect(after("前‸測試«後", "*")).toBe("前*‸測試«*後");
  });

  test("several at once go from the outside in, as one after the other", () => {
    expect(after("«測試‸", "＊「～")).toBe("*「~«測試‸~」*");
    expect(after("«測試‸", "＊", "「", "～")).toBe("*「~«測試‸~」*");
  });

  test.each(["「ㄅ", "a", "(", "_", "『』", " *", ""])("%j replaces it", (text) => {
    expect(after("前«測試‸後", text)).toBe(`前${text}«‸後`);
  });

  test("with no selection the symbol is only typed", () => {
    expect(after("前‸後", "「")).toBe("前「«‸後");
  });

  test("pasted, it replaces the selection", () => {
    const { state } = applyEditIntent(stateShown("«測試‸"), { _tag: "Paste", text: "*" });
    expect(shown(state)).toBe("*«‸");
  });

  test("the spaces at the ends stay outside", () => {
    expect(after("前« \t測 試　‸後", "*")).toBe("前 \t*«測 試‸*　後");
    expect(after("前«  ‸後", "*")).toBe("前*«‸後");
  });

  test("the rest of the note, its line endings and the task a line is linked to stay", () => {
    const state = createState("一\r\n- [ ] 測試 ^t-1\r\n三", {
      anchor: { line: 1, column: 6 },
      focus: { line: 1, column: 8 },
    });
    const { state: now, change } = typed(state, "*");
    expect(serializeNoteText(now.note)).toBe("一\r\n- [ ] *測試* ^t-1\r\n三");
    expect(change).toEqual({ from: 1, removed: 1, inserted: 1 });
  });
});

describe("typing a symbol over selected lines", () => {
  const list = lines("- [ ] «一", "", "1. 二 ", "> - 三", "# 四", "五‸六");

  test("wraps the text of each, past what it starts with", () => {
    const once = lines("- [ ] ~«一~", "", "1. ~二~ ", "> - ~三~", "# ~四~", "~五‸~六");
    const twice = lines("- [ ] ~~«一~~", "", "1. ~~二~~ ", "> - ~~三~~", "# ~~四~~", "~~五‸~~六");
    expect(after(list, "~")).toBe(once);
    expect(after(list, "~", "~")).toBe(twice);
    expect(after(list, "～～")).toBe(twice);
  });

  test("「 goes once around it all", () => {
    expect(after(list, "「")).toBe(lines("- [ ] 「«一", "", "1. 二 ", "> - 三", "# 四", "五‸」六"));
  });

  test("other symbols typed after go inside those already there, on every line", () => {
    const both = lines("- *~«一~*", "- *~二~*", "- *~三‸~*");
    expect(after(lines("- «一", "- 二", "- 三‸"), "*~")).toBe(both);
    expect(after(lines("- «一", "- 二", "- 三‸"), "*", "~")).toBe(both);
    expect(after(lines("«一", "二‸"), "*「~")).toBe(lines("*「~«一~*", "*~二‸~」*"));
    expect(after(lines("«一", "二‸"), "*", "「", "~")).toBe(lines("*「~«一~*", "*~二‸~」*"));
  });

  test("what a line starts with is never wrapped, though selected", () => {
    expect(after("«- [ ] 一‸", "「")).toBe("- [ ] 「«一‸」");
    expect(after(lines("«## 一", "- 二‸"), "*")).toBe(lines("## *«一*", "- *二‸*"));
    expect(after(lines("«> [!note] 題", "> 文‸"), "*")).toBe(lines("> [!note] *«題*", "> *文‸*"));
    expect(after("«- ‸一", "*")).toBe("*«‸一");
  });

  test("a line only reached at its edge has nothing in it to wrap", () => {
    expect(after(lines("一«", "二", "‸三"), "*")).toBe(lines("一", "*«二‸*", "三"));
  });

  test("text that reads as a line's start once wrapped is wrapped again", () => {
    expect(after("- «x‸", "[")).toBe("- [«x‸]");
    expect(after("- «x‸", "[", "[")).toBe("- [[«x‸]]");
    expect(after("1. «x‸ 後", "【", "【")).toBe("1. [[«x‸]] 後");
    expect(after("> «!note‸", "[", "[")).toBe("> [[«!note‸]]");
    expect(after("«*‸", "*", "*")).toBe("**«*‸**");
    const twice = lines("- [[«甲]]", "- [[x]]", "- [ ] [[乙]]", "- [ ]", "- [[丙‸]]");
    const items = lines("- «甲", "- x", "- [ ] 乙", "- [ ]", "- 丙‸");
    expect(after(items, "[", "[")).toBe(twice);
    expect(after(lines("- «x", "- y‸"), "[", "[")).toBe(lines("- [[«x]]", "- [[y‸]]"));
  });

  test("a divider stays one", () => {
    expect(after(lines("«一", "---", "二‸"), "*")).toBe(lines("*«一*", "---", "*二‸*"));
  });
});

describe("typing a symbol over a block", () => {
  test.each([
    ["in a code block", lines("```", "«碼‸", "```"), lines("```", "*«‸", "```")],
    ["reaching into one", lines("«前", "```", "碼‸", "```"), lines("*«‸", "```")],
    ["with one in the middle", lines("«前", "```", "碼", "```", "後‸"), "*«‸"],
    ["in the frontmatter", lines("---", "a: «b‸", "---"), lines("---", "a: *«‸", "---")],
  ])("%s it replaces the selection", (_, before, then) => {
    expect(after(before, "*")).toBe(then);
  });

  test("a code block only reached at its edge does not count", () => {
    const block = lines("```", "碼", "```");
    expect(after(lines("«前", `‸${block}`), "*")).toBe(lines("*«前‸*", block));
  });
});

describe("typing a symbol in a table", () => {
  const withRow = (row: string) => lines("| a | b |", "|---|---|", row);

  test("wraps text within a cell", () => {
    expect(after(withRow("| 一«二‸ | 三 |"), "＊")).toBe(withRow("| 一*«二‸* | 三 |"));
    expect(after(withRow("| 一«二‸ | 三 |"), "[", "[")).toBe(withRow("| 一[[«二‸]] | 三 |"));
    expect(after(withRow("| ‸一二« | 三 |"), "「*")).toBe(withRow("| 「*‸一二«*」 | 三 |"));
  });

  test("a | in the text goes on being escaped, and the cells stay the cells", () => {
    expect(after(withRow("| «一\\|二‸ | 三 |"), "`")).toBe(withRow("| `«一\\|二‸` | 三 |"));
    expect(after(withRow("| `一«|二‸` | 三 |"), "*")).toBe(withRow("| `一*«|二‸*` | 三 |"));
    expect(after(withRow("| `a«|b‸c` | 三 |"), "`", "*")).toBe(withRow("| `a`*«\\|b‸*`c` | 三 |"));
    expect(after(withRow("| «一‸ ` | 三 ` |"), "`")).toBe(withRow("| `«一‸` ` | 三 ` |"));
  });

  test("from cell to cell, or out of the table, it replaces the selection", () => {
    expect(after(withRow("| «一 | 三‸ |"), "*")).toBe(withRow("| *«‸ |  |"));
    expect(after(lines("«前", withRow("| 一 | 三 |"), "後‸"), "*")).toBe("*«‸");
  });

  test("where the table shows its source too, a | is never taken in", () => {
    const intent = { _tag: "InsertText", text: "*", typed: true } as const;
    const inSource = (row: string) =>
      shown(applyEditIntent(stateShown(withRow(row)), intent).state);
    expect(inSource("| «一 | 三‸ |")).toBe(withRow("| *«‸ |"));
    expect(inSource("«| 一 ‸| 三 |")).toBe(withRow("*«‸| 三 |"));
    expect(inSource("| 一 |« 三 |‸")).toBe(withRow("| 一 |*«‸"));
    expect(inSource("| «一‸ | 三 |")).toBe(withRow("| *«一‸* | 三 |"));
  });
});

test("each time is an undo step of its own, which brings the text and the selection back", () => {
  const start = stateShown("前«測試‸後");
  let state = start;
  let history = emptyHistory;
  for (const at of [0, 10]) {
    const intent = { _tag: "InsertText", text: "*", typed: true } as const;
    const edit = applyEditIntent(state, intent);
    history = recordEdit(history, state, edit, editKindOf(intent), at);
    state = edit.state;
  }
  const once = undo(history) ?? panic("nothing to undo");
  expect(shown(once.edit.state)).toBe("前*«測試‸*後");
  const back = undo(once.history) ?? panic("nothing more to undo");
  expect(back.edit.state).toEqual(start);
  expect(shown((redo(back.history) ?? panic("nothing to redo")).edit.state)).toBe("前*«測試‸*後");
});
