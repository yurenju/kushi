import type { TextRange } from "./inline.ts";

/**
 * A place between two characters: a line index and a column, counted in
 * UTF-16 code units into that line's text (the same unit the DOM uses).
 */
export type Position = {
  readonly line: number;
  readonly column: number;
  /**
   * In a cell its table row does not have written: how many cells after the
   * last one it has, from 1, `column` then being the line's end. Such a cell
   * is drawn where a row has fewer cells than its table's header, and is
   * written once something is typed in it (see table-editing.ts).
   */
  readonly beyond?: number;
};

/**
 * The selection range. `anchor` is where it started, `focus` where the caret
 * is; they are equal when the selection is just a caret.
 */
export type Selection = { readonly anchor: Position; readonly focus: Position };

export const caret = (line: number, column: number): Selection => {
  const position = { line, column };
  return { anchor: position, focus: position };
};

export const comparePositions = (a: Position, b: Position): number =>
  a.line !== b.line
    ? a.line - b.line
    : a.column !== b.column
      ? a.column - b.column
      : (a.beyond ?? 0) - (b.beyond ?? 0);

export const isCollapsed = (selection: Selection): boolean =>
  comparePositions(selection.anchor, selection.focus) === 0;

/**
 * Whether `selection` touches the range `[from, to]` of line `line`, both
 * ends included: the caret is in it or right at its edges, or the
 * selection overlaps or covers it.
 */
export const selectionTouches = (selection: Selection, line: number, range: TextRange): boolean => {
  const { start, end } = orderedRange(selection);
  return (
    comparePositions(start, { line, column: range.to }) <= 0 &&
    comparePositions(end, { line, column: range.from }) >= 0
  );
};

/** The selection's ends in document order. */
export const orderedRange = (selection: Selection): { start: Position; end: Position } =>
  comparePositions(selection.anchor, selection.focus) <= 0
    ? { start: selection.anchor, end: selection.focus }
    : { start: selection.focus, end: selection.anchor };
