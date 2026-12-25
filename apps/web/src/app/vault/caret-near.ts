import {
  caret,
  changeBetween,
  type NoteText,
  type Position,
} from "@kushi/core/editor/core/index.ts";

/**
 * The caret where `position` of `before` is in `note`, the same note changed
 * outside, or as near it as `note` has: on its line, moved with the lines
 * added or gone above it, or the last.
 */
export const caretNear = (before: NoteText, note: NoteText, position: Position) => {
  const { from, removed, inserted } = changeBetween(before, note);
  const shift = position.line >= from + removed ? inserted - removed : 0;
  const line = Math.min(position.line + shift, note.lines.length - 1);
  const column = Math.min(position.column, note.lines[line]?.text.length ?? 0);
  return caret(line, column);
};
