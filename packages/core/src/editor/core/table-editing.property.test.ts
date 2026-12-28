import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import {
  applyEditIntent,
  createState,
  describeTableRow,
  type EditIntent,
  type Position,
  rowCells,
  selectInTables,
  serializeNoteText,
  type Table,
  tableAt,
  tablesOf,
} from "./index.ts";

const ending = fc.constantFrom("\n", "\r\n");
const cellText = fc
  .array(
    fc.constantFrom(
      "一",
      "a",
      " ",
      "**",
      "<br>",
      "\\|",
      "1.5",
      "[x](y.md)",
      "`",
      "[[",
      "`a|b`",
      "👩‍👩‍👧",
    ),
    {
      maxLength: 4,
    },
  )
  .map((pieces) => pieces.join(""));

const row = fc.oneof(
  {
    arbitrary: fc
      .tuple(fc.array(cellText, { minLength: 1, maxLength: 4 }), fc.boolean())
      .map(([cells, closed]) => `| ${cells.join(" | ")} ${closed ? "|" : ""}`),
    weight: 4,
  },
  { arbitrary: fc.constantFrom("|  |  |  |", "|", "||   |"), weight: 1 },
);

/** What each line of a quote starts with; nothing, for a table in none. */
const quote = fc.oneof(fc.constant(""), fc.constantFrom("> ", ">", "> > ", ">> "));

/** A note with a table of three columns between two lines of text, its line endings mixed, in a quote or not. */
const noteText = fc
  .tuple(
    fc.tuple(cellText, cellText, cellText),
    fc.array(row, { minLength: 1, maxLength: 3 }),
    fc.array(ending, { minLength: 8, maxLength: 8 }),
    quote,
    quote,
  )
  .map(([header, rows, endings, marks, marksBefore]) =>
    ["前文", `| ${header.join(" | ")} |`, "|:--|---|--:|", ...rows, "後文"]
      .map((text, index) => (index === 0 ? marksBefore : marks) + text + (endings[index] ?? "\n"))
      .join(""),
  );

const positionIn = (raw: string) => {
  const { lines } = createState(raw).note;
  return fc
    .nat({ max: lines.length - 1 })
    .chain((line) =>
      fc.nat({ max: lines[line]?.text.length ?? 0 }).map((column): Position => ({ line, column })),
    );
};

const stateArbitrary = noteText.chain((raw) =>
  fc.tuple(positionIn(raw), positionIn(raw), fc.boolean()).map(([anchor, focus, isCaret]) => {
    const { note } = createState(raw);
    const selection = selectInTables(note, tablesOf(note), {
      anchor: isCaret ? focus : anchor,
      focus,
    });
    return { note, selection };
  }),
);

const typed = fc.oneof(
  fc.string({ unit: "grapheme", maxLength: 4 }),
  fc.constantFrom("|", "\\", "a|b", "`", "[[", "\n", "x\r\n| y |", "<br>"),
);

const intent: fc.Arbitrary<EditIntent> = fc.oneof(
  fc.record({ _tag: fc.constant("InsertText" as const), text: typed }),
  fc.record({ _tag: fc.constant("Paste" as const), text: typed }),
  fc.constantFrom<EditIntent>(
    { _tag: "InsertLineBreak" },
    { _tag: "InsertBreakInItem" },
    { _tag: "IndentItem" },
    { _tag: "OutdentItem" },
    { _tag: "DeleteBackward" },
    { _tag: "DeleteForward" },
    { _tag: "DeleteSelection" },
  ),
);

/** What each cell of a row holds, a `|` in it the same escaped or not. */
const cellsOn = (note: Parameters<typeof rowCells>[0], table: Table, line: number) =>
  rowCells(note, table, line).map(({ content }) =>
    note.lines[line]?.text.slice(content.from, content.to).replaceAll("\\|", "|"),
  );

/** What is in the longer of two texts and not in the shorter, which is otherwise the same; undefined when it is not. */
const apart = (one: string, other: string): string | undefined => {
  const [short, long] = one.length < other.length ? [one, other] : [other, one];
  let from = 0;
  while (from < short.length && short[from] === long[from]) from += 1;
  return long.endsWith(short.slice(from))
    ? long.slice(from, from + long.length - short.length)
    : undefined;
};

/** The keys that can add a row, or take an empty one away. */
const ROW_KEYS = new Set<EditIntent["_tag"]>(["InsertLineBreak", "IndentItem", "DeleteBackward"]);

describe("any edit in a table", () => {
  test("with the selection in one cell changes that cell alone", () => {
    fc.assert(
      fc.property(stateArbitrary, intent, (state, cmd) => {
        const { note, selection } = state;
        const { anchor, focus } = selection;
        const table = tableAt(note, focus.line);
        fc.pre(table !== undefined && anchor.line === focus.line);
        // In a row with more cells than the header, a lone ` can still take in the next cell.
        fc.pre(
          table !== undefined &&
            rowCells(note, table, focus.line).length === table.alignments.length,
        );
        const next = applyEditIntent(state, cmd, tablesOf(note)).state;
        if (ROW_KEYS.has(cmd._tag) && next.note.lines.length !== note.lines.length) return;
        const now = tableAt(next.note, focus.line);
        expect(now).toEqual(table);
        const others = (lines: typeof note.lines) =>
          lines.filter((_, line) => line !== focus.line && line < note.lines.length);
        expect(others(next.note.lines)).toEqual(others(note.lines));
        expect(next.note.lines[focus.line]?.ending).toBe(note.lines[focus.line]?.ending);
        if (table === undefined || anchor.column !== focus.column) return;
        const before = cellsOn(note, table, focus.line);
        const after = cellsOn(next.note, table, focus.line);
        const changed = after.filter((text, index) => text !== (before[index] ?? "")).length;
        expect(changed).toBeLessThanOrEqual(1);
        expect(after.length).toBe(before.length);
      }),
    );
  });

  test("changes no other line when it adds a row or takes one away, always an empty one", () => {
    fc.assert(
      fc.property(stateArbitrary, intent, (state, cmd) => {
        const { note, selection } = state;
        const table = tableAt(note, selection.focus.line);
        fc.pre(table !== undefined && tableAt(note, selection.anchor.line) === table);
        const next = applyEditIntent(state, cmd, tablesOf(note)).state;
        const rows = next.note.lines.length - note.lines.length;
        if (rows === 0) return;
        expect(ROW_KEYS).toContain(cmd._tag);
        const changed = apart(serializeNoteText(note), serializeNoteText(next.note));
        expect(changed).toMatch(/^[> |]*(\r?\n)[> |]*$/);
        expect(tablesOf(next.note)).toEqual([{ ...table, to: (table?.to ?? 0) + rows }]);
      }),
      { numRuns: 300 },
    );
  });

  test("across cells keeps every row and the delimiter row", () => {
    fc.assert(
      fc.property(stateArbitrary, intent, (state, cmd) => {
        const { note, selection } = state;
        const table = tableAt(note, selection.focus.line);
        fc.pre(table !== undefined && tableAt(note, selection.anchor.line) === table);
        const next = applyEditIntent(state, cmd, tablesOf(note)).state;
        const rows = next.note.lines.length - note.lines.length;
        const to = (table?.to ?? 0) + (ROW_KEYS.has(cmd._tag) ? rows : 0);
        expect(tableAt(next.note, table?.from ?? 0)).toEqual({ ...table, to });
      }),
    );
  });

  test("leaves the caret at a place it can be in, and says which lines changed", () => {
    fc.assert(
      fc.property(stateArbitrary, intent, (state, cmd) => {
        const { state: next, change } = applyEditIntent(state, cmd, tablesOf(state.note));
        const old = state.note.lines;
        const now = next.note.lines;
        expect(now.slice(0, change.from)).toEqual(old.slice(0, change.from));
        expect(now.slice(change.from + change.inserted)).toEqual(
          old.slice(change.from + change.removed),
        );
        expect(change.inserted - change.removed).toBe(now.length - old.length);
        const tables = tablesOf(next.note);
        const placed = selectInTables(next.note, tables, next.selection);
        // An edit can leave the caret inside a `<br>` or before a row's |; the editor then places it.
        const moves = change.removed === 0 && change.inserted === 0;
        expect(moves ? next.selection : placed).toEqual(placed);
      }),
    );
  });

  test("a row's cells and spans cover its line, wherever the caret is", () => {
    fc.assert(
      fc.property(stateArbitrary, ({ note, selection: { focus } }) => {
        const table = tableAt(note, focus.line);
        fc.pre(table !== undefined);
        if (table === undefined) return;
        const text = note.lines[focus.line]?.text ?? "";
        const { spans } = describeTableRow(note, table, focus.line, focus.column);
        expect(spans.map(({ from, to }) => text.slice(from, to)).join("")).toBe(text);
      }),
    );
  });
});
