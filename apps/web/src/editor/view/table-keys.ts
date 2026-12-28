import {
  cellAt,
  cellEnd,
  cellStart,
  comparePositions,
  hangingTextEnd,
  lineCount,
  lineText,
  nextRow,
  type NoteText,
  outsideTable,
  type Position,
  type RowCell,
  rowCells,
  stepInCell,
  type Table,
  tableOn,
} from "@kushi/core/editor/core/index.ts";
import { caretBox, graphemeStops } from "./dom-position.ts";
import type { RowMove } from "./input.ts";

/** A place the caret can be at, and where it is drawn there. */
type Stop = { readonly position: Position; readonly x: number; readonly middle: number };

/** Places drawn on one visual row. */
type VisualRow = readonly Stop[];

/** What ↑ or ↓ moves from. */
export type RowMoveFrom = {
  readonly note: NoteText;
  /** The tables drawn as tables. */
  readonly tables: readonly Table[];
  readonly from: Position;
  readonly move: RowMove;
  /** The title of the folded callout that hides line `line`, if one does. */
  readonly hides: (line: number) => number | undefined;
};

export type TableKeys = {
  /**
   * Where ↑ or ↓ goes from a place in a table, or next to one it enters: to
   * the row above or below in the same cell, then to the same column of the
   * next row, then out of the table. Undefined for every other move, which
   * is the browser's.
   */
  readonly move: (from: RowMoveFrom) => Position | undefined;
  /** Says that the caret went to `position` by the last `move`: another from there keeps its column. */
  readonly moved: (position: Position) => void;
};

/** `stops`, in order, by the visual row each is on. */
const visualRows = (stops: readonly Stop[]): VisualRow[] => {
  const rows: Stop[][] = [];
  for (const stop of stops) {
    const row = rows.at(-1);
    const last = row?.at(-1);
    // Rows are at least a line apart, and what is on one is centred alike, give or take a font.
    if (row !== undefined && last !== undefined && Math.abs(last.middle - stop.middle) < 8) {
      row.push(stop);
    } else {
      rows.push([stop]);
    }
  }
  return rows;
};

/** The one of `items` that is nearest, the first of those as near. */
const nearest = <Item>(items: readonly Item[], distance: (item: Item) => number) => {
  let best: { readonly item: Item; readonly away: number } | undefined;
  for (const item of items) {
    const away = distance(item);
    if (best === undefined || away < best.away) best = { item, away };
  }
  return best?.item;
};

const nearestTo = (row: VisualRow | undefined, x: number): Position | undefined =>
  nearest(row ?? [], (stop) => Math.abs(stop.x - x))?.position;

/**
 * ↑ and ↓ in the tables `root` draws. Chromium goes through a table's cells
 * sideways, one after another, and Firefox past the whole table, so these
 * moves are made from where the text is drawn.
 */
export const createTableKeys = (root: HTMLElement): TableKeys => {
  /** The column a run of ↑ and ↓ keeps to, and where it has come. */
  let run: { readonly x: number; readonly at: Position | undefined } | undefined;

  const stopAt = (position: Position): Stop => {
    const { left, top, height } = caretBox(root, position);
    return { position, x: left, middle: top + height / 2 };
  };

  const rowsOfCell = (note: NoteText, line: number, cell: RowCell): VisualRow[] => {
    const stops = [stopAt(cellStart(line, cell))];
    const text = lineText(note, line);
    let column: number | undefined = cell.content.from;
    while (column !== undefined) {
      column = stepInCell(text, cell, column, "forward");
      if (column !== undefined) stops.push(stopAt({ line, column }));
    }
    return visualRows(stops);
  };

  /** The visual rows of a line that is no row of a table, of the text that does not hang. */
  const rowsOfLine = (note: NoteText, line: number): VisualRow[] => {
    const start = hangingTextEnd(note, line);
    return visualRows(
      graphemeStops(root, line)
        .filter((column) => column >= start)
        .map((column) => stopAt({ line, column })),
    );
  };

  /** Where a move at `x` enters row `line` of `table` from outside: the nearest column. */
  const intoRow = ({ note, move }: RowMoveFrom, table: Table, x: number): Position | undefined => {
    const line = move === "down" || table.to === table.from + 1 ? table.from : table.to;
    const cell = nearest(rowCells(note, table, line), (each) => {
      const box = cellBox(line, each);
      return Math.max(box.left - x, x - box.right, 0);
    });
    if (cell === undefined) return undefined;
    return nearestTo(rowsOfCell(note, line, cell).at(move === "down" ? 0 : -1), x);
  };

  const cellBox = (line: number, cell: RowCell): DOMRect =>
    caretBox(root, cellEnd(line, cell), "cell");

  /** Where a move at `x` out of `table` ends; at the note's edge the caret stays at `from`. */
  const outOf = (move: RowMoveFrom, table: Table, x: number): Position => {
    const { note, tables, from, hides } = move;
    const up = move.move === "up";
    const outside = outsideTable(note, table, up ? "backward" : "forward");
    if (outside === undefined) return from;
    const title = hides(outside.line);
    if (title !== undefined) return { line: title, column: lineText(note, title).length };
    const other = tableOn(tables, outside.line);
    if (other !== undefined) return intoRow(move, other, x) ?? outside;
    return nearestTo(rowsOfLine(note, outside.line).at(up ? -1 : 0), x) ?? outside;
  };

  /** The table beside line `line` that the move goes to, past what is folded. */
  const tableBeside = ({ note, tables, move, hides }: RowMoveFrom, line: number) => {
    let next = move === "up" ? line - 1 : line + 1;
    while (next >= 0 && next < lineCount(note) && hides(next) !== undefined) {
      if (move === "up") return undefined;
      next += 1;
    }
    return tableOn(tables, next);
  };

  return {
    move: (move) => {
      const { note, tables, from } = move;
      const place = cellAt(note, tables, from);
      const beside = place === undefined ? tableBeside(move, from.line) : undefined;
      if (place === undefined && beside === undefined) return undefined;
      const goesOn = run?.at !== undefined && comparePositions(run.at, from) === 0;
      const here = stopAt(from);
      const x = goesOn && run !== undefined ? run.x : here.x;
      const step = move.move === "up" ? -1 : 1;
      const rows =
        place === undefined
          ? rowsOfLine(note, from.line)
          : rowsOfCell(note, place.line, place.cell);
      const at = rows.findIndex((row) =>
        row.some((stop) => Math.abs(stop.middle - here.middle) < 8),
      );
      const next = at === -1 ? undefined : rows[at + step];
      if (place === undefined) {
        // On another visual row of the line, the browser's own move stays on it.
        if (next !== undefined || beside === undefined) return undefined;
        run = { x, at: undefined };
        return intoRow(move, beside, x);
      }
      run = { x, at: undefined };
      if (next !== undefined) return nearestTo(next, x);
      const line = nextRow(place.table, place.line, step === 1 ? "forward" : "backward");
      if (line === undefined) return outOf(move, place.table, x);
      const cells = rowCells(note, place.table, line);
      const cell = cells[place.index] ?? cells.at(-1);
      if (cell === undefined) return undefined;
      return nearestTo(rowsOfCell(note, line, cell).at(step === 1 ? 0 : -1), x);
    },
    moved: (position) => {
      if (run !== undefined) run = { ...run, at: position };
    },
  };
};
