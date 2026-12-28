/**
 * Tables (表格): which lines of a note make one, and the cells (格子) of each
 * row. A row stays one line of the note, whose text is its raw Markdown; a
 * cell is a range of it.
 */
import type { BlockLine } from "./blocks.ts";
import type { TextRange } from "./inline.ts";
import {
  type FileEmbeds,
  inlineSpans,
  quoteDepthOf,
  separatorBars,
  type Span,
  TABLE_ROW,
  unescapedBars,
} from "./line-description.ts";
import { lineCount, lineText, type NoteText } from "./note-text.ts";

/** How a column is aligned, as the `:`s in the delimiter row say; undefined when they say nothing. */
export type TableAlignment = "left" | "center" | "right" | undefined;

/**
 * A table: the header row on line `from`, the delimiter row on the line
 * after it, then its body rows up to line `to`, included.
 */
export type Table = {
  readonly from: number;
  readonly to: number;
  /** One for each column the header has. */
  readonly alignments: readonly TableAlignment[];
};

/** A note's tables, and which of them each line is in. */
export type NoteTables = {
  readonly all: readonly Table[];
  readonly at: readonly (Table | undefined)[];
};

/**
 * One cell a row has written: from the `|` before it up to the next `|`, or
 * the end of the line. `content` is its text, without the spaces beside the
 * `|`s; in a cell with none, the place where text goes.
 */
export type Cell = TextRange & { readonly content: TextRange };

const BLANK = /^[ \t]*$/;

/** One cell of a delimiter row, such as `---` or `:--:`. */
const DELIMITER_CELL = /^[ \t]*(:?)-+(:?)[ \t]*$/;

/** The cells of `text` with the `|`s in `bars` between them. */
const cellsBetween = (text: string, bars: readonly TextRange[]): Cell[] =>
  bars.flatMap((bar, index) => {
    const next = bars[index + 1];
    const to = next?.from ?? text.length;
    const inside = text.slice(bar.to, to);
    if (BLANK.test(inside)) {
      // After a row's last `|` there is no other cell.
      if (next === undefined) return [];
      const at = bar.to + Math.min(1, inside.length);
      return [{ from: bar.from, to, content: { from: at, to: at } }];
    }
    const from = bar.to + (/^[ \t]*/.exec(inside)?.[0].length ?? 0);
    const end = bar.to + inside.replace(/[ \t]+$/, "").length;
    return [{ from: bar.from, to, content: { from, to: end } }];
  });

/** Whether `bar` has a space on both sides, or an end of `text`, as those written between cells do. */
const isSpaced = (text: string, { from, to }: TextRange): boolean =>
  BLANK.test(text.charAt(from - 1)) && BLANK.test(text.charAt(to));

/**
 * The cells the row `text` has, in a table of `columns` columns. A `|` in a
 * code span or a link's source does not end a cell, unless that leaves the
 * row short and the `|` has spaces around it: a `` ` `` or a `[` in one cell
 * can pair up with one in another, which is no reason to join them. An edit
 * writes a row so that this holds (see `keepingCells` in table-editing.ts).
 */
export const cellsOf = (text: string, columns: number): readonly Cell[] => {
  const every = unescapedBars(text);
  // Only what `parseInline` finds can hold a `|`, and most rows have none.
  if (!/[`[]/.test(text)) return cellsBetween(text, every);
  const separators = separatorBars(text);
  const cells = cellsBetween(text, separators);
  if (cells.length >= columns || separators.length === every.length) return cells;
  const between = new Set(separators.map(({ from }) => from));
  const split = cellsBetween(
    text,
    every.filter((bar) => between.has(bar.from) || isSpaced(text, bar)),
  );
  return split.length <= columns ? split : cells;
};

/** The alignments the delimiter row `text` gives, or undefined when it is none. */
export const alignmentsOf = (text: string): TableAlignment[] | undefined => {
  if (!text.includes("-") || !TABLE_ROW.test(text)) return undefined;
  const cells = cellsBetween(text, unescapedBars(text));
  const alignments: TableAlignment[] = [];
  for (const { from, to } of cells) {
    const match = DELIMITER_CELL.exec(text.slice(from + 1, to));
    if (match === null) return undefined;
    const [, left, right] = match;
    alignments.push(
      right === ":" ? (left === ":" ? "center" : "right") : left === ":" ? "left" : undefined,
    );
  }
  return cells.length === 0 ? undefined : alignments;
};

/** Whether `text` is a row that goes with the row `other` when right beside it: in as many quotes. */
export const isRowBeside = (text: string, other: string): boolean =>
  TABLE_ROW.test(text) && quoteDepthOf(text) === quoteDepthOf(other);

/**
 * The tables of `note`, in one pass over it. Every row starts with a `|`,
 * after up to three spaces, and in a quote after its `>`s: as many on every
 * row of a table. A delimiter row makes a table of the line above
 * it, when that has as many cells, and of the rows right below; other text
 * right below is not taken in, as GFM would (ADR 0005). A line in a block
 * (`blocks`, from `scanBlocks`) is no row.
 */
export const scanTables = (
  note: NoteText,
  blocks: readonly (BlockLine | undefined)[],
): NoteTables => {
  const isRow = (line: number): boolean =>
    line < lineCount(note) && blocks[line] === undefined && TABLE_ROW.test(lineText(note, line));
  const all: Table[] = [];
  const at: (Table | undefined)[] = [];
  for (let line = 0; line < note.lines.length; line++) {
    if (!isRow(line) || !isRow(line + 1)) continue;
    const alignments = alignmentsOf(lineText(note, line + 1));
    if (alignments === undefined) continue;
    if (cellsOf(lineText(note, line), alignments.length).length !== alignments.length) {
      continue;
    }
    const depth = quoteDepthOf(lineText(note, line));
    const isInQuote = (row: number): boolean => quoteDepthOf(lineText(note, row)) === depth;
    if (!isInQuote(line + 1)) continue;
    let to = line + 1;
    while (isRow(to + 1) && isInQuote(to + 1)) to += 1;
    const table = { from: line, to, alignments };
    all.push(table);
    for (let row = line; row <= to; row++) at[row] = table;
    line = to;
  }
  return { all, at };
};

/** Which of a table's rows a line is. */
export type RowPart = "header" | "delimiter" | "body";

export const rowPartOf = (table: Table, line: number): RowPart =>
  line === table.from ? "header" : line === table.from + 1 ? "delimiter" : "body";

/** How to draw one cell. */
export type CellDescription = {
  /** The range of the line's text it draws, empty for a cell the row does not have written. */
  readonly spans: readonly Span[];
  /** Where its text is; a caret in it is at one of these columns. */
  readonly content: TextRange;
  readonly alignment: TableAlignment;
  /** For a cell the row does not have written (see `Position.beyond`): which one. */
  readonly beyond?: number;
};

/** How to draw a table's row: its cells, none for the delimiter row, which is not drawn. */
export type RowDescription = {
  readonly part: RowPart;
  readonly cells: readonly CellDescription[];
  /** All of the line's spans, in order. */
  readonly spans: readonly Span[];
};

/** A `\|`, or a `<br>` as it can be written. */
const IN_CELL = /\\\||<br[ \t]*\/?>/gi;

/** `span`, of a cell's text, cut at each `\|` and `<br>` in it. Code has no `<br>`s. */
const cutInCell = (text: string, span: Span): Span[] => {
  if (span.role !== "text") return [span];
  const spans: Span[] = [];
  let at = span.from;
  const push = (from: number, to: number, role: Span["role"] = "text") => {
    if (to > from) spans.push({ ...span, from, to, role });
  };
  for (const match of text.slice(span.from, span.to).matchAll(IN_CELL)) {
    const from = span.from + match.index;
    const isEscape = match[0] === "\\|";
    if (!isEscape && span.styles.includes("code")) continue;
    push(at, from);
    at = from + (isEscape ? 1 : match[0].length);
    push(from, at, isEscape ? "cell-escape" : "cell-break");
  }
  push(at, span.to);
  return spans;
};

/** `span` with the address of its link as it is outside a table: a bare URL is parsed with the `\` of each `\|`. */
const withoutEscapes = (span: Span): Span =>
  span.link?.kind === "external" && span.link.url.includes("\\|")
    ? { ...span, link: { ...span.link, url: span.link.url.replaceAll("\\|", "|") } }
    : span;

/** The spans of a cell's text, `content` of the row `text`. */
export const cellSpans = (text: string, { from, to }: TextRange): Span[] => {
  const found: FileEmbeds = [];
  if (from === to) return [];
  return inlineSpans(text, from, to, found, true).flatMap((span) =>
    cutInCell(text, withoutEscapes(span)),
  );
};

/**
 * A cell of a row as it is drawn, written in the row or not. `from` and `to`
 * are where it is in the line, `to` being the `|` after it or the line's end.
 */
export type RowCell = Cell & {
  /** For a cell the row does not have written (see `Position.beyond`): which one. */
  readonly beyond?: number;
};

/** `cell` with the spaces after its text up to the caret, at column `caret` of its line. */
const withCaret = (cell: Cell, caret: number | undefined): Cell =>
  caret !== undefined && cell.content.to < caret && caret <= cell.to
    ? { ...cell, content: { from: cell.content.from, to: caret } }
    : cell;

/**
 * The cells of line `line` of `note`, a row of `table`, filled up to as many
 * as the header has; none for the delimiter row. With the caret at `caret`,
 * a column of the line, in the spaces after a cell's text, as after typing
 * one, those before the caret are part of its content.
 */
export const rowCells = (
  note: NoteText,
  table: Table,
  line: number,
  caret?: number,
): readonly RowCell[] => {
  if (rowPartOf(table, line) === "delimiter") return [];
  const { length } = table.alignments;
  const text = lineText(note, line);
  const cells: RowCell[] = cellsOf(text, length).map((cell) => withCaret(cell, caret));
  const written = cells.length;
  const end = { from: text.length, to: text.length };
  for (let beyond = 1; written + beyond <= length; beyond++) {
    cells.push({ ...end, content: end, beyond });
  }
  return cells;
};

/** How to draw line `line` of `note`, a row of `table`, as one of its rows; `caret` as for `rowCells`. */
export const describeTableRow = (
  note: NoteText,
  table: Table,
  line: number,
  caret?: number,
): RowDescription => {
  const text = lineText(note, line);
  const part = rowPartOf(table, line);
  const mark = (from: number, to: number): Span[] =>
    from === to ? [] : [{ from, to, role: "cell-mark", styles: [] }];
  const rows = rowCells(note, table, line, caret);
  const cells = rows.map(({ from, to, content, beyond }, index): CellDescription => {
    // What is before the first cell and after the last one written goes with them.
    const start = index === 0 ? 0 : from;
    const next = rows[index + 1];
    const end = next === undefined || next.beyond !== undefined ? text.length : to;
    const spans =
      beyond !== undefined && index > 0
        ? []
        : [
            ...mark(start, content.from),
            ...cellSpans(text, content),
            ...mark(content.to, Math.max(end, content.to)),
          ];
    const alignment = table.alignments[index];
    return { spans, content, alignment, ...(beyond === undefined ? {} : { beyond }) };
  });
  return {
    part,
    cells,
    spans: part === "delimiter" ? mark(0, text.length) : cells.flatMap(({ spans }) => spans),
  };
};
