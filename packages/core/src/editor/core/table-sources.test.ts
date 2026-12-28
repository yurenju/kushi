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

describe("a delimiter row with the caret on it", () => {
  test("leaves its table as source", () => {
    const sources = noTableSources(createState(NOTE).note);
    expect(tablesShown(sources, caret(1, 3)).map(({ from }) => from)).toEqual([4]);
    expect(tablesShown(sources, caret(0, 0))).toHaveLength(2);
  });
});
