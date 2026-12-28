import { panic } from "../../lib/result/index.ts";
import { describe, expect, test } from "vitest";
import {
  applyEditIntent,
  caret,
  createState,
  type EditIntent,
  noTableSources,
  tableAt,
  tableSourcesAfter,
  tablesOf,
  tablesShown,
  toggleTableSource,
} from "./index.ts";

const NOTE = ["| a |", "|---|", "| 1 |", "", "| b |", "|---|"].join("\n");

/** The first line of each table drawn as one after `intents`, each at its place, once the table on line 0 was switched. */
const shownAfter = (...intents: readonly (readonly [number, number, EditIntent])[]) => {
  let state = createState(NOTE);
  const table = tableAt(state.note, 0);
  let sources = noTableSources(state.note);
  if (table !== undefined) sources = toggleTableSource(sources, table);
  for (const [line, column, intent] of intents) {
    const { state: next, change } = applyEditIntent(
      { note: state.note, selection: caret(line, column) },
      intent,
    );
    state = next;
    sources = tableSourcesAfter(sources, state.note, change);
  }
  return tablesShown(sources, caret(99, 0)).map(({ from }) => from);
};

const type = (text: string): EditIntent => ({ _tag: "InsertText", text });

describe("switching a table to its source", () => {
  test("is for that table alone, and switches back", () => {
    const { note } = createState(NOTE);
    const table = tableAt(note, 0) ?? panic("no table");
    const once = toggleTableSource(noTableSources(note), table);
    expect(tablesShown(once, caret(3, 0)).map(({ from }) => from)).toEqual([4]);
    expect(tablesShown(toggleTableSource(once, table), caret(3, 0))).toHaveLength(2);
  });

  test("lasts while its text changes, and lines come above it", () => {
    expect(shownAfter([2, 5, type(" 2 |")])).toEqual([4]);
    expect(shownAfter([0, 0, type("前\n\n")])).toEqual([6]);
  });

  test("lasts while it is no table for the moment", () => {
    const remove: EditIntent = { _tag: "DeleteForward" };
    expect(shownAfter([1, 0, remove], [1, 0, type("|")])).toEqual([4]);
  });

  test("takes in a row added below, not a table of its own", () => {
    expect(shownAfter([2, 5, type("\n| 2 |")])).toEqual([5]);
  });
});

test("a line left empty in the quote of a table shown as source is no part of it", () => {
  const { note, selection } = createState("> | a |\n> |---|", caret(1, 7));
  const table = tableAt(note, 0) ?? panic("no table");
  const { state, change } = applyEditIntent({ note, selection }, { _tag: "InsertLineBreak" });
  const sources = tableSourcesAfter(
    toggleTableSource(noTableSources(note), table),
    state.note,
    change,
  );
  expect([state.note.lines[2]?.text, ...sources.lines]).toEqual(["> ", 0, 1]);
});

describe("a change over several tables", () => {
  const table = (name: string) => `| ${name} |\n|---|\n| 1 |`;
  /** The header of each table shown as source once `before`, with its second table switched, becomes `after`. */
  const sourcesAfter = (before: string, after: string) => {
    const { note } = createState(before);
    const second = tablesOf(note)[1] ?? panic("no second table");
    const next = createState(after).note;
    const sources = tableSourcesAfter(toggleTableSource(noTableSources(note), second), next, {
      from: 0,
      removed: note.lines.length,
      inserted: next.lines.length,
    });
    const shown = tablesShown(sources, caret(99, 0));
    return tablesOf(next)
      .filter((each) => !shown.includes(each))
      .map((each) => next.lines[each.from]?.text);
  };
  const three = [table("a"), table("b"), table("c")].join("\n\n");

  test("leaves the source of the same one shown", () => {
    expect(sourcesAfter(`前\n${three}`, `後\n${three}`)).toEqual(["| b |"]);
    expect(sourcesAfter(three, three.replace("| b |", "| 改 |"))).toEqual(["| 改 |"]);
  });

  test("goes by the header where there are more or fewer tables", () => {
    expect(sourcesAfter(three, `${table("新")}\n\n${three}`)).toEqual(["| b |"]);
    expect(sourcesAfter(three, [table("a"), table("c")].join("\n\n"))).toEqual([]);
  });
});

describe("a delimiter row with the caret on it", () => {
  test("leaves its table as source", () => {
    const sources = noTableSources(createState(NOTE).note);
    expect(tablesShown(sources, caret(1, 3)).map(({ from }) => from)).toEqual([4]);
    expect(tablesShown(sources, caret(0, 0))).toHaveLength(2);
    const all = { anchor: { line: 0, column: 0 }, focus: { line: 5, column: 5 } };
    expect(tablesShown(sources, all)).toHaveLength(2);
  });
});
