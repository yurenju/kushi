/**
 * Where a caret can be in the tables drawn as tables, and how it moves
 * through them. Every place in such a table is in a cell's content: never
 * among the `|`s and spaces around it, nor inside a `<br>` or a `\|`.
 *
 * The functions take `tables`, those of the note's tables that are drawn as
 * tables; one shown as source is ordinary text.
 */
import { boundaries } from "./graphemes.ts";
import type { TextRange } from "./inline.ts";
import { lineCount, lineText, type NoteText } from "./note-text.ts";
import { comparePositions, orderedRange, type Position, type Selection } from "./selection.ts";
import { cellSpans, type RowCell, rowCells, type Table } from "./tables.ts";

/** The one of `tables` line `line` is in. */
export const tableOn = (tables: readonly Table[], line: number): Table | undefined =>
  tables.find(({ from, to }) => from <= line && line <= to);

const inCell = (line: number, column: number, { beyond }: RowCell): Position =>
  beyond === undefined ? { line, column } : { line, column, beyond };

export const cellStart = (line: number, cell: RowCell): Position =>
  inCell(line, cell.content.from, cell);

export const cellEnd = (line: number, cell: RowCell): Position =>
  inCell(line, cell.content.to, cell);

/** Which of a row's `cells` a place in the row is in; between two, the one before the `|`. */
export const cellIndexAt = (
  cells: readonly RowCell[],
  { column, beyond }: Pick<Position, "column" | "beyond">,
): number => {
  if (beyond !== undefined) {
    const at = cells.findIndex((cell) => cell.beyond === beyond);
    if (at !== -1) return at;
  }
  const at = cells.findIndex((cell) => cell.beyond === undefined && column <= cell.to);
  if (at !== -1) return at;
  // After the row's last `|`.
  const lastWritten = cells.findLastIndex((cell) => cell.beyond === undefined);
  return Math.max(lastWritten, 0);
};

/** A cell with a place in it: its table and row, the row's cells, and which of them it is. */
export type CellPlace = {
  readonly table: Table;
  readonly line: number;
  readonly cells: readonly RowCell[];
  readonly index: number;
  readonly cell: RowCell;
};

/**
 * The cell `position` is in, or undefined where no table is drawn, and on a
 * delimiter row. Its content has the spaces after its text up to `position`,
 * if that `isCaret`: they are drawn only there.
 */
export const cellAt = (
  note: NoteText,
  tables: readonly Table[],
  position: Position,
  isCaret = true,
): CellPlace | undefined => {
  const { line, column } = position;
  const table = tableOn(tables, line);
  if (table === undefined) return undefined;
  const cells = rowCells(note, table, line, isCaret ? column : undefined);
  const index = cellIndexAt(cells, position);
  const cell = cells[index];
  return cell === undefined ? undefined : { table, line, cells, index, cell };
};

/** Whether two places are in the same cell. */
export const sameCell = (a: CellPlace | undefined, b: CellPlace | undefined): boolean =>
  a !== undefined && b !== undefined && a.line === b.line && a.index === b.index;

/** The `<br>`s and `\|`s of a cell: each is drawn as one thing, which the caret is before or after. */
const wholesIn = (text: string, content: TextRange): TextRange[] =>
  content.from === content.to || !/[\\<]/.test(text)
    ? []
    : cellSpans(text, content).flatMap(({ from, to, role }) =>
        role === "cell-break"
          ? [{ from, to }]
          : role === "cell-escape"
            ? [{ from, to: to + 1 }]
            : [],
      );

/** The columns the caret stops at in `cell`, from its start to its end. */
export const cellStops = (text: string, { content: { from, to } }: RowCell): number[] => {
  const wholes = wholesIn(text, { from, to });
  const stops = boundaries(text.slice(from, to)).map((at) => at + from);
  if (wholes.length === 0) return stops;
  const edges = wholes.flatMap((whole) => [whole.from, whole.to]);
  return [...new Set([...stops, ...edges])]
    .filter((at) => !wholes.some((whole) => whole.from < at && at < whole.to))
    .toSorted((a, b) => a - b);
};

/** The next place the caret stops at in `cell`, or undefined at its edge. */
export const stepInCell = (
  text: string,
  cell: RowCell,
  column: number,
  direction: "backward" | "forward",
): number | undefined => {
  const stops = cellStops(text, cell);
  return direction === "forward"
    ? stops.find((at) => at > column)
    : stops.findLast((at) => at < column);
};

/** The place in the table nearest to `position`, `isCaret` as for `cellAt`; outside the tables, the same place. */
export const placeInTables = (
  note: NoteText,
  tables: readonly Table[],
  position: Position,
  isCaret = true,
): Position => {
  const table = tableOn(tables, position.line);
  if (table === undefined) return { line: position.line, column: position.column };
  if (position.line === table.from + 1) {
    // The delimiter row is not drawn.
    const last = rowCells(note, table, table.from).at(-1);
    return last === undefined ? position : cellEnd(table.from, last);
  }
  const place = cellAt(note, tables, position, isCaret);
  if (place === undefined) return position;
  const { line, cell } = place;
  const { from, to } = cell.content;
  const column = Math.min(Math.max(position.column, from), to);
  const whole = wholesIn(lineText(note, line), cell.content).find(
    (each) => each.from < column && column < each.to,
  );
  return inCell(line, whole?.from ?? column, cell);
};

/** `selection` with both ends at places the caret can be (see `placeInTables`). */
export const selectInTables = (
  note: NoteText,
  tables: readonly Table[],
  { anchor, focus }: Selection,
): Selection => {
  const isCaret = comparePositions(anchor, focus) === 0;
  return {
    anchor: placeInTables(note, tables, anchor, isCaret),
    focus: placeInTables(note, tables, focus, isCaret),
  };
};

/** The row above or below line `line` of `table`, past the delimiter row; undefined past its first and last. */
export const nextRow = (
  table: Table,
  line: number,
  direction: "backward" | "forward",
): number | undefined => {
  const step = direction === "forward" ? 1 : -1;
  const next = line + step === table.from + 1 ? line + 2 * step : line + step;
  return table.from <= next && next <= table.to ? next : undefined;
};

/** Where the caret goes that leaves `table`, or undefined when nothing is there. */
export const outsideTable = (
  note: NoteText,
  table: Table,
  direction: "backward" | "forward",
): Position | undefined => {
  if (direction === "forward") {
    return table.to + 1 < lineCount(note) ? { line: table.to + 1, column: 0 } : undefined;
  }
  const line = table.from - 1;
  return line < 0 ? undefined : { line, column: lineText(note, line).length };
};

/** The start of the first cell of `table`, or the end of its last. */
export const tableEdge = (note: NoteText, table: Table, edge: "start" | "end"): Position => {
  const line = edge === "start" || table.to === table.from + 1 ? table.from : table.to;
  const cells = rowCells(note, table, line);
  const cell = edge === "start" ? cells[0] : cells.at(-1);
  if (cell === undefined) return { line, column: 0 };
  return edge === "start" ? cellStart(line, cell) : cellEnd(line, cell);
};

/** The place in the cell before or after the one `position` is in, in another row if need be: its nearer edge. */
export const nextCell = (
  note: NoteText,
  { table, line, cells, index }: CellPlace,
  direction: "backward" | "forward",
): { readonly line: number; readonly cell: RowCell } | undefined => {
  const beside = cells[direction === "forward" ? index + 1 : index - 1];
  if (beside !== undefined) return { line, cell: beside };
  const row = nextRow(table, line, direction);
  if (row === undefined) return undefined;
  const cell = rowCells(note, table, row).at(direction === "forward" ? 0 : -1);
  return cell === undefined ? undefined : { line: row, cell };
};

/**
 * Where ArrowLeft (backward) or ArrowRight (forward) moves the caret from
 * `position`, in a table or into one from the line beside it; undefined for
 * every other move. At the start of a note, or its end, it stays.
 */
export const stepInTables = (
  note: NoteText,
  tables: readonly Table[],
  position: Position,
  direction: "backward" | "forward",
): Position | undefined => {
  const forward = direction === "forward";
  const { line, column } = position;
  const place = cellAt(note, tables, position);
  if (place === undefined) {
    const atEdge = column === (forward ? lineText(note, line).length : 0);
    const table = atEdge ? tableOn(tables, line + (forward ? 1 : -1)) : undefined;
    return table === undefined ? undefined : tableEdge(note, table, forward ? "start" : "end");
  }
  const within = stepInCell(lineText(note, line), place.cell, column, direction);
  if (within !== undefined) return { line, column: within };
  const next = nextCell(note, place, direction);
  if (next === undefined) {
    const outside = outsideTable(note, place.table, direction);
    // Another table can be right there, with other `>`s.
    return outside === undefined ? position : placeInTables(note, tables, outside);
  }
  return forward ? cellStart(next.line, next.cell) : cellEnd(next.line, next.cell);
};

/** `range` cut down to the cell the caret at `position` is in, if it is in one. */
export const withinCell = (
  note: NoteText,
  tables: readonly Table[],
  position: Position,
  range: Selection,
): Selection => {
  const place = cellAt(note, tables, position);
  if (place === undefined) return range;
  const first = cellStart(place.line, place.cell);
  const last = cellEnd(place.line, place.cell);
  const { start, end } = orderedRange(range);
  const clamped = (at: Position): Position =>
    comparePositions(at, first) < 0 ? first : comparePositions(at, last) > 0 ? last : at;
  return { anchor: clamped(start), focus: clamped(end) };
};
