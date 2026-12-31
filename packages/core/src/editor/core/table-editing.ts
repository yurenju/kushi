/**
 * What an edit does in the tables drawn as tables (see table-cells.ts). A row
 * is one line and stays one: nothing typed, pasted or deleted in a cell adds
 * a `|` or a line break to it, takes one away, or joins it to another line.
 * Only the lines of the cells edited change. The keys that add a row, take
 * an empty one away or make a table change no other line either.
 */
import { unreachable } from "../../lib/result/index.ts";
import type { EditIntent, EditorState } from "./edit-intents.ts";
import type { TextRange } from "./inline.ts";
import {
  isBlankInQuote,
  quoteDepthOf,
  quoteMarksEnd,
  separatorBars,
  TABLE_ROW,
} from "./line-description.ts";
import { linkCompletion } from "./link-completion.ts";
import { itemMarksOf } from "./list-editing.ts";
import { noteContextOf } from "./note-context.ts";
import { lineCount, lineText, type NoteText } from "./note-text.ts";
import {
  comparePositions,
  isCollapsed,
  orderedRange,
  type Position,
  type Selection,
} from "./selection.ts";
import {
  cellAt,
  cellEnd,
  cellIndexAt,
  type CellPlace,
  cellStart,
  nextCell,
  nextRow,
  sameCell,
  stepInCell,
  tableEdge,
  tableOn,
} from "./table-cells.ts";
import {
  alignmentsOf,
  cellsOf,
  isRowBeside,
  type RowCell,
  rowCells,
  rowPartOf,
  type Table,
} from "./tables.ts";

/**
 * An edit in tables: first the text of some lines is replaced, each line
 * staying one, then perhaps a range of the note, as `replaceRange` does.
 */
export type TableEdit = {
  readonly rows: ReadonlyMap<number, string>;
  readonly replace?: { readonly from: Position; readonly to: Position; readonly text: string };
  /** Where the caret goes, unless after what `replace` wrote. */
  readonly caret?: Position;
  /** See `Edit.alone`. */
  readonly alone?: true;
};

const moveTo = (caret: Position): TableEdit => ({ rows: new Map(), caret });

const BLANK = /^[ \t]*$/;

/** The quote marks `text` starts with, none outside a quote. */
const quoteMarksIn = (text: string): string => text.slice(0, quoteMarksEnd(text));

/** `text` as a cell can hold it: on one line, its `|`s escaped. */
const asCellText = (text: string): string =>
  text
    .replaceAll(/^[ \t]*[\r\n]\s*|\s*[\r\n][ \t]*$/g, "")
    .replaceAll(/[ \t]*[\r\n]\s*/g, " ")
    .replaceAll(/(?<!\\)\|/g, "\\|");

/** `inner`, what is between two `|`s, with every `|` escaped that would end a cell there. */
const escapeBars = (inner: string): { readonly text: string; readonly at: readonly number[] } => {
  if (!inner.includes("|")) return { text: inner, at: [] };
  const at = separatorBars(`|${inner}`).flatMap(({ from }) => (from === 0 ? [] : [from - 1]));
  return {
    text: at.reduceRight((text, bar) => `${text.slice(0, bar)}\\${text.slice(bar)}`, inner),
    at,
  };
};

/** What a row's cell holds, with the spaces around its text: all from the `|` before it to the next. */
const insideOf = (text: string, { from, to }: TextRange): string => text.slice(from + 1, to);

/** Whether the row `text` of `table` is read as cells that hold `insides`. */
const isReadAs = (text: string, insides: readonly string[], { alignments }: Table): boolean => {
  const cells = cellsOf(text, alignments.length);
  return (
    cells.length === insides.length &&
    cells.every((cell, index) => insideOf(text, cell).trim() === insides[index]?.trim())
  );
};

const escapeEveryBar = (text: string): string => text.replaceAll(/(?<!\\)\|/g, "\\|");

/** `inside` with a space on both sides at least. */
const spaced = (inside: string): string =>
  `${/^[ \t]/.test(inside) ? "" : " "}${inside}${/[ \t]$/.test(inside) ? "" : " "}`;

/**
 * The row `text` of `table`, whose cells are to hold `insides`, written so
 * that it is read so. As it is it may not be: a `` ` `` or a `[` just typed,
 * or one whose pair is gone, can pair up with one in another cell. Then
 * every `|` in a cell is escaped and those between them get their spaces, by
 * which `cellsOf` tells them.
 */
const keepingCells = (text: string, insides: readonly string[], table: Table): string => {
  if (isReadAs(text, insides, table)) return text;
  const head = text.slice(0, text.indexOf("|"));
  const tail = /(?<!\\)\|[ \t]*$/.exec(text)?.[0] ?? "";
  const written = insides.map((inside) => spaced(escapeEveryBar(inside)));
  const result = `${head}|${written.join("|")}${tail}`;
  // With more cells than the header has, no way of writing them says which are.
  return isReadAs(result, written, table) ? result : text;
};

/** Whether the row `text` ends with a `|`. */
const isClosed = (text: string): boolean =>
  separatorBars(text).at(-1)?.to === text.trimEnd().length;

/** The row `text` with `range` of its cell `cell` replaced by `written`, and the column after that. */
const withCellText = (
  text: string,
  cell: RowCell,
  { from, to }: TextRange,
  written: string,
): {
  readonly text: string;
  readonly column: number;
  /** What the cell holds then, and the column that starts at. */
  readonly inside: string;
  readonly start: number;
} => {
  if (cell.beyond !== undefined) {
    if (written === "") return { text, column: text.length, inside: "", start: text.length };
    const before = `${text}${isClosed(text) ? "" : " |"}${"  |".repeat(cell.beyond - 1)} ${written}`;
    const inside = ` ${written} `;
    return {
      text: `${before} |`,
      column: before.length,
      inside,
      start: before.length + 1 - inside.length,
    };
  }
  const start = cell.from + 1;
  let before = text.slice(start, from);
  let after = text.slice(to, cell.to);
  const wasEmpty = BLANK.test(text.slice(start, cell.to));
  if (wasEmpty && written !== "") {
    before ||= " ";
    after ||= " ";
  }
  const { text: inner, at } = escapeBars(before + written + after);
  const caret = before.length + written.length;
  let column = start + caret + at.filter((bar) => bar < caret).length;
  let rest = text.slice(cell.to);
  if (BLANK.test(inner)) {
    // A blank after the row's last `|` would be no cell.
    if (rest === "") rest = "|";
    if (written === "") column = start + Math.min(1, inner.length);
  }
  // A `\` right before the `|` would escape it.
  const gap = inner.endsWith("\\") && rest !== "" ? " " : "";
  return { text: text.slice(0, start) + inner + gap + rest, column, inside: inner + gap, start };
};

/** `withCellText` for the cell at `place` in the row `text`, whose other cells stay as they are. */
const editedRow = (
  text: string,
  { table, cells, index, cell }: Pick<CellPlace, "table" | "cells" | "index" | "cell">,
  range: TextRange,
  written: string,
): { readonly text: string; readonly column: number } => {
  const row = withCellText(text, cell, range, written);
  const { inside, start, column } = row;
  if (inside === "" && cell.beyond !== undefined) return row;
  const insides = cells.flatMap((each, at) => {
    if (at === index) return [inside];
    if (each.beyond === undefined) return [insideOf(text, each)];
    return at < index ? ["  "] : [];
  });
  const kept = keepingCells(row.text, insides, table);
  if (kept === row.text) return row;
  const now = cellsOf(kept, table.alignments.length)[index] ?? cell;
  const lead = /^[ \t]/.test(inside) ? 0 : 1;
  const before = escapeEveryBar(inside.slice(0, column - start));
  return { text: kept, column: now.from + 1 + lead + before.length };
};

/**
 * The row `text` with `open` and `close` around `range` of the cell at
 * `place`, and where the text between them is then: a `|` in it may have
 * been given a `\` for the row to keep its cells.
 */
export const wrappedInCell = (
  text: string,
  place: CellPlace,
  range: TextRange,
  open: string,
  close: string,
): TextRange & { readonly text: string } => {
  const inside = text.slice(range.from, range.to);
  const row = editedRow(text, place, range, open + inside + close);
  const to = row.column - close.length;
  let from = to;
  for (const character of Array.from(inside).toReversed()) {
    while (from > 0 && !row.text.slice(0, from).endsWith(character)) from -= 1;
    from -= character.length;
  }
  // A `|` it starts with goes with the `\` it was given.
  if (inside.startsWith("|") && row.text[from - 1] === "\\") from -= 1;
  return { text: row.text, from, to };
};

/** The rows from `start` to `end`, both in `table`, with the text between them taken away. */
const clearedRows = (
  note: NoteText,
  table: Table,
  start: Position,
  end: Position,
): Map<number, string> => {
  const rows = new Map<number, string>();
  for (let line = start.line; line <= end.line; line++) {
    const cells = rowCells(note, table, line);
    const first = line === start.line ? cellIndexAt(cells, start) : 0;
    const last = line === end.line ? cellIndexAt(cells, end) : cells.length - 1;
    const was = lineText(note, line);
    const insides = cells
      .filter(({ beyond }) => beyond === undefined)
      .map((cell) => insideOf(was, cell));
    let text = was;
    // From the last, so that those before stay where they are.
    for (let index = last; index >= first; index--) {
      const cell = cells[index];
      if (cell === undefined || cell.beyond !== undefined) continue;
      // An end can be in the spaces after a cell's text, as typed.
      const from = line === start.line && index === first ? start.column : cell.content.from;
      const to = line === end.line && index === last ? end.column : cell.content.to;
      if (from >= to) continue;
      const cleared = withCellText(text, cell, { from, to }, "");
      text = cleared.text;
      insides[index] = cleared.inside;
    }
    if (text !== was) rows.set(line, keepingCells(text, insides, table));
  }
  return rows;
};

/** `rows` with `written` put in the cell at `position`, and the caret after it. */
const writeInCell = (
  note: NoteText,
  place: CellPlace,
  position: Position,
  rows: Map<number, string>,
  written: string,
): TableEdit => {
  const { table, line, index, cell } = place;
  if (cell.beyond !== undefined) {
    if (written === "") return { rows, caret: position };
    // Nothing of the row it starts in was cleared: it has no text from there on.
    const { text, column } = editedRow(lineText(note, line), place, cell, written);
    return { rows: rows.set(line, text), caret: { line, column } };
  }
  const text = rows.get(line);
  if (text === undefined && written === "") return { rows, caret: position };
  const now = text === undefined ? note : withText(note, line, text);
  const caret = { line, column: position.column };
  const cells = rowCells(now, table, line, caret.column);
  const at = cells[index] ?? cell;
  const { from, to } = at.content;
  const column = Math.min(Math.max(caret.column, from), to);
  const result = editedRow(
    lineText(now, line),
    { table, cells, index, cell: at },
    { from: column, to: column },
    written,
  );
  return {
    rows: rows.set(line, result.text),
    caret: { line, column: result.column },
  };
};

const withText = (note: NoteText, line: number, text: string): NoteText => ({
  lines: note.lines.map((each, index) => (index === line ? { ...each, text } : each)),
});

/** Replaces what is between `start` and `end`, at least one of them in a table or a table between them. */
const replaceSelection = (
  note: NoteText,
  tables: readonly Table[],
  { start, end }: { start: Position; end: Position },
  text: string,
): TableEdit | undefined => {
  const first = cellAt(note, tables, start);
  const last = cellAt(note, tables, end);
  if (first === undefined && last === undefined) return undefined;
  if (first !== undefined && first.table === last?.table) {
    const written = asCellText(text);
    if (sameCell(first, last) && first.cell.beyond === undefined) {
      const range = { from: start.column, to: end.column };
      const { line } = first;
      const result = editedRow(lineText(note, line), first, range, written);
      return { rows: new Map([[line, result.text]]), caret: { line, column: result.column } };
    }
    return writeInCell(note, first, start, clearedRows(note, first.table, start, end), written);
  }
  // A table taken in whole goes; of one taken in only in part, the cells are cleared.
  const cleared =
    first !== undefined && comparePositions(start, tableEdge(note, first.table, "start")) > 0
      ? first
      : undefined;
  const clearedAfter =
    last !== undefined && comparePositions(end, tableEdge(note, last.table, "end")) < 0
      ? last
      : undefined;
  const rows = new Map([
    ...(cleared === undefined
      ? []
      : clearedRows(note, cleared.table, start, tableEdge(note, cleared.table, "end"))),
    ...(clearedAfter === undefined
      ? []
      : clearedRows(note, clearedAfter.table, tableEdge(note, clearedAfter.table, "start"), end)),
  ]);
  const to =
    clearedAfter !== undefined
      ? {
          line: clearedAfter.table.from - 1,
          column: lineText(note, clearedAfter.table.from - 1).length,
        }
      : last === undefined
        ? end
        : { line: last.table.to, column: lineText(note, last.table.to).length };
  if (first === undefined) return { rows, replace: { from: start, to, text } };
  const after = lineText(note, to.line);
  const marksEnd = quoteMarksEnd(after);
  if (cleared === undefined) {
    const from = { line: first.table.from, column: 0 };
    // A line it only reaches the start of stays as it is.
    if (text === "" && to.column <= marksEnd) {
      return { rows, replace: { from, to: { line: to.line, column: 0 }, text } };
    }
    const marks = quoteMarksIn(lineText(note, from.line));
    const textFrom = { line: to.line, column: Math.max(to.column, marksEnd) };
    return { rows, replace: { from, to: textFrom, text: marks + text } };
  }
  const written = writeInCell(note, cleared, start, rows, asCellText(text));
  const from = { line: cleared.table.to + 1, column: 0 };
  // Nothing is between two tables with other `>`s, the one right below the other.
  if (from.line > to.line) return written;
  // What is left of the line after keeps its quote marks, and must not become a row.
  const marks = after.slice(0, Math.min(to.column, marksEnd));
  const left = marks + after.slice(to.column);
  const apart = isRowBeside(left, lineText(note, cleared.table.to)) ? `${marks.trimEnd()}\n` : "";
  return { ...written, replace: { from, to, text: apart + marks } };
};

const lineEnd = (note: NoteText, line: number): Position => ({
  line,
  column: lineText(note, line).length,
});

/** What the row `text` has before its first `|`: its quote marks and spaces, as they are written. */
const indentOf = (text: string): string => text.slice(0, text.indexOf("|"));

/** A row of `columns` empty cells, and the column the text of the one at `index` goes at. */
const emptyRow = (indent: string, columns: number, index: number) => ({
  text: `${indent}|${"  |".repeat(columns)}`,
  column: indent.length + 2 + 3 * index,
});

/** Adds an empty row after the last of `table`, the caret in its cell at `index`. */
const addRow = (note: NoteText, table: Table, index: number): TableEdit => {
  const columns = table.alignments.length;
  const row = emptyRow(indentOf(lineText(note, table.to)), columns, Math.min(index, columns - 1));
  const end = lineEnd(note, table.to);
  return {
    rows: new Map(),
    replace: { from: end, to: end, text: `\n${row.text}` },
    caret: { line: table.to + 1, column: row.column },
  };
};

/** Whether line `line` is a body row of `table` with nothing in any cell. */
const isEmptyRow = (note: NoteText, table: Table, line: number): boolean =>
  rowPartOf(table, line) === "body" &&
  rowCells(note, table, line).every(({ content }) => content.from === content.to);

/** Takes line `line`, a body row, away. */
const removeRow = (note: NoteText, line: number): TableEdit => {
  const isLast = line + 1 === lineCount(note);
  const from = isLast ? lineEnd(note, line - 1) : { line, column: 0 };
  const to = isLast ? lineEnd(note, line) : { line: line + 1, column: 0 };
  return { rows: new Map(), replace: { from, to, text: "" } };
};

/**
 * Takes line `line`, the last row of its table, away, the caret going to the
 * line after it. Where the note ends there, or that line is not in as many
 * quotes, an empty line with the row's quote marks takes its place instead.
 */
const leaveTable = (note: NoteText, line: number): TableEdit => {
  const text = lineText(note, line);
  const next = line + 1 < lineCount(note) ? lineText(note, line + 1) : undefined;
  if (next === undefined || quoteDepthOf(next) !== quoteDepthOf(text)) {
    const [from, to] = [{ line, column: 0 }, lineEnd(note, line)];
    return { rows: new Map(), replace: { from, to, text: quoteMarksIn(text) } };
  }
  return { ...removeRow(note, line), caret: { line, column: quoteMarksEnd(next) } };
};

/**
 * Enter: to the same column of the next row. On the last row it adds one, or
 * takes that row away and leaves the table when it is empty.
 */
const moveDown = (note: NoteText, { table, line, index }: CellPlace): TableEdit => {
  const row = nextRow(table, line, "forward");
  if (row === undefined) {
    return isEmptyRow(note, table, line) ? leaveTable(note, line) : addRow(note, table, index);
  }
  const cells = rowCells(note, table, row);
  const cell = cells[index] ?? cells.at(-1);
  return moveTo(cell === undefined ? { line: row, column: 0 } : cellEnd(row, cell));
};

/**
 * The line break Enter puts in place of a selection from `start` that a
 * table is in part of: it goes on with the item or the quote `start` is in.
 */
const lineBreakAt = (note: NoteText, tables: readonly Table[], start: Position): string => {
  const text = lineText(note, start.line);
  const table = tableOn(tables, start.line);
  if (table !== undefined) {
    const isWhole = comparePositions(start, tableEdge(note, table, "start")) === 0;
    return isWhole ? `\n${quoteMarksIn(text)}` : "\n";
  }
  const marks = itemMarksOf(note, start.line, text.slice(0, start.column));
  const goesOn = marks !== undefined && start.column >= marks.contentFrom;
  return `\n${goesOn ? (marks.nextItem ?? "") : ""}`;
};

/** Whether a delimiter row is among the rows right above the row on line `line` (backward) or right below it. */
const isDelimiterBeside = (
  note: NoteText,
  line: number,
  direction: "backward" | "forward",
): boolean => {
  const step = direction === "forward" ? 1 : -1;
  for (let at = line + step; at >= 0 && at < lineCount(note); at += step) {
    const text = lineText(note, at);
    if (!isRowBeside(text, lineText(note, line))) return false;
    if (alignmentsOf(text) !== undefined) return true;
  }
  return false;
};

/**
 * Enter at the end of a header row just typed, `| a | b |`: makes a table of
 * it with a delimiter row and an empty row, the caret in that one's first
 * cell. Undefined on any other line, right above a delimiter row, and in the
 * rows below one, even one that does not fit its header.
 */
const makeTable = (note: NoteText, { line, column }: Position): TableEdit | undefined => {
  const text = lineText(note, line);
  if (column !== text.length || !TABLE_ROW.test(text)) return undefined;
  const columns = cellsOf(text, 0).length;
  if (columns === 0 || !isClosed(text) || alignmentsOf(text) !== undefined) return undefined;
  if (isDelimiterBeside(note, line, "backward")) return undefined;
  if (noteContextOf(note).blocks[line] !== undefined) return undefined;
  const next = line + 1 < lineCount(note) ? lineText(note, line + 1) : "";
  if (isRowBeside(next, text) && alignmentsOf(next) !== undefined) return undefined;
  const indent = indentOf(text);
  const row = emptyRow(indent, columns, 0);
  // A table in the rows below would be taken in as more rows.
  const apart = isDelimiterBeside(note, line, "forward") ? `\n${indent.trimEnd()}` : "";
  const end = { line, column };
  return {
    rows: new Map(),
    replace: {
      from: end,
      to: end,
      text: `\n${indent}|${" --- |".repeat(columns)}\n${row.text}${apart}`,
    },
    caret: { line: line + 2, column: row.column },
  };
};

/** Backspace or Delete with a caret on a line beside a table: the line goes if it is blank; nothing is joined to a row. */
const deleteBeside = (
  note: NoteText,
  tables: readonly Table[],
  { line, column }: Position,
  direction: "backward" | "forward",
): TableEdit | undefined => {
  const text = lineText(note, line);
  const backward = direction === "backward";
  if (column !== (backward ? 0 : text.length)) return undefined;
  const table = tableOn(tables, backward ? line - 1 : line + 1);
  if (table === undefined) return undefined;
  const edge = tableEdge(note, table, backward ? "end" : "start");
  const beyond = backward ? line + 1 : line - 1;
  const joinsRows =
    beyond >= 0 &&
    beyond < lineCount(note) &&
    isRowBeside(lineText(note, beyond), lineText(note, table.from));
  if (!isBlankInQuote(text) || joinsRows) return backward ? moveTo(edge) : moveTo({ line, column });
  return backward
    ? {
        rows: new Map(),
        replace: {
          from: { line: line - 1, column: lineText(note, line - 1).length },
          to: { line, column: text.length },
          text: "",
        },
        caret: edge,
      }
    : {
        rows: new Map(),
        replace: { from: { line, column: 0 }, to: { line: line + 1, column: 0 }, text: "" },
        caret: { ...edge, line },
      };
};

const deleteOne = (
  { note }: EditorState,
  tables: readonly Table[],
  position: Position,
  direction: "backward" | "forward",
): TableEdit | undefined => {
  const place = cellAt(note, tables, position);
  if (place === undefined) return deleteBeside(note, tables, position, direction);
  const { line, cell } = place;
  const to = stepInCell(lineText(note, line), cell, position.column, direction);
  if (to === undefined && direction === "backward" && isEmptyRow(note, place.table, line)) {
    const above = nextRow(place.table, line, "backward") ?? place.table.from;
    const cells = rowCells(note, place.table, above);
    const beside = cells[place.index] ?? cells.at(-1);
    return {
      ...removeRow(note, line),
      caret: beside === undefined ? lineEnd(note, above) : cellEnd(above, beside),
      alone: true,
    };
  }
  if (to === undefined || cell.beyond !== undefined) return moveTo(position);
  const range = { from: Math.min(to, position.column), to: Math.max(to, position.column) };
  const { text, column } = editedRow(lineText(note, line), place, range, "");
  return { rows: new Map([[line, text]]), caret: { line, column } };
};

/**
 * What `intent` does when it reaches a table drawn as one, or makes one, or
 * undefined when it does what it does anywhere else. `text` is what it writes, for one that
 * writes text.
 */
export const tableEditOf = (
  state: EditorState,
  intent: EditIntent,
  tables: readonly Table[],
  text: string,
): TableEdit | undefined => {
  const { note, selection } = state;
  if (intent._tag === "InsertLineBreak" && isCollapsed(selection)) {
    const made = makeTable(note, selection.focus);
    if (made !== undefined) return made;
  }
  if (tables.length === 0) return undefined;
  const range = orderedRange(selection);
  const place = cellAt(note, tables, selection.focus);
  const inOneTable =
    place !== undefined && place.table === cellAt(note, tables, selection.anchor)?.table;
  switch (intent._tag) {
    case "InsertText":
    case "Paste":
      return replaceSelection(note, tables, range, text);
    case "DeleteSelection":
      return replaceSelection(note, tables, range, "");
    case "InsertLineBreak":
      return inOneTable
        ? moveDown(note, place)
        : replaceSelection(note, tables, range, lineBreakAt(note, tables, range.start));
    case "InsertBreakInItem":
      return replaceSelection(note, tables, range, inOneTable ? "<br>" : "\n");
    case "IndentItem":
    case "OutdentItem": {
      if (!inOneTable) return undefined;
      const forward = intent._tag === "IndentItem";
      const next = nextCell(note, place, forward ? "forward" : "backward");
      if (next !== undefined) return moveTo(cellEnd(next.line, next.cell));
      return forward ? addRow(note, place.table, 0) : moveTo(selection.focus);
    }
    case "DeleteBackward":
    case "DeleteForward":
      return isCollapsed(selection)
        ? deleteOne(
            state,
            tables,
            range.start,
            intent._tag === "DeleteBackward" ? "backward" : "forward",
          )
        : replaceSelection(note, tables, range, "");
    case "CompleteLink": {
      const completion =
        place === undefined ? undefined : linkCompletion(state, intent.text, intent.title);
      return completion === undefined
        ? undefined
        : replaceSelection(
            note,
            tables,
            { start: completion.from, end: completion.to },
            completion.text,
          );
    }
    case "ToggleTask":
    // It works out itself what goes in a cell.
    case "InsertImages":
      return undefined;
    default:
      return unreachable(intent);
  }
};

/**
 * The range to copy for `selection`: one that goes from cell to cell takes
 * in the `|` a row starts with when it starts in its first cell, at the
 * start, and the one it ends with likewise, so that whole rows are copied as
 * Markdown.
 */
export const copiedRange = (
  note: NoteText,
  tables: readonly Table[],
  selection: Selection,
): { readonly start: Position; readonly end: Position } => {
  const { start, end } = orderedRange(selection);
  const first = cellAt(note, tables, start);
  const last = cellAt(note, tables, end);
  if (sameCell(first, last)) return { start, end };
  const fromRowStart =
    first !== undefined &&
    first.index === 0 &&
    comparePositions(start, cellStart(first.line, first.cell)) === 0;
  const toRowEnd =
    last !== undefined &&
    last.index === last.cells.length - 1 &&
    comparePositions(end, cellEnd(last.line, last.cell)) === 0;
  return {
    start: fromRowStart ? { line: start.line, column: 0 } : start,
    end: toRowEnd ? { line: end.line, column: lineText(note, end.line).length } : end,
  };
};
