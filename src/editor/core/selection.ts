/**
 * A place between two characters: a line index and a column, counted in
 * UTF-16 code units into that line's text (the same unit the DOM uses).
 */
export type Position = { readonly line: number; readonly column: number };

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
  a.line !== b.line ? a.line - b.line : a.column - b.column;

export const isCollapsed = (selection: Selection): boolean =>
  comparePositions(selection.anchor, selection.focus) === 0;

/** The selection's ends in document order. */
export const orderedRange = (selection: Selection): { start: Position; end: Position } =>
  comparePositions(selection.anchor, selection.focus) <= 0
    ? { start: selection.anchor, end: selection.focus }
    : { start: selection.focus, end: selection.anchor };
