import type { LineChange } from "./edit-intents.ts";
import { lineCount, lineText, type NoteText } from "./note-text.ts";
import { comparePositions, orderedRange, type Position, type Selection } from "./selection.ts";

/** Whether `column` of `text` is between the two halves of one character. */
const splitsCharacter = (text: string, column: number): boolean =>
  /[\uD800-\uDBFF]/u.test(text.charAt(column - 1)) && /[\uDC00-\uDFFF]/u.test(text.charAt(column));

/**
 * Where the place `offset` of `before` is in `after`: what is the same at the
 * start and the end of both stays around it, and in what was replaced it goes
 * no further than that does. Text put in right at the place comes after it.
 * The change began no later than `from`: without that, `哈` typed in front of
 * another cannot be told from one typed behind it.
 */
const offsetAfter = (before: string, after: string, offset: number, from = Infinity): number => {
  const shorter = Math.min(before.length, after.length);
  let start = 0;
  while (start < Math.min(shorter, from) && before[start] === after[start]) start += 1;
  if (offset <= start) return offset;
  let end = 0;
  while (end < shorter - start && before.at(-1 - end) === after.at(-1 - end)) end += 1;
  const at =
    offset >= before.length - end
      ? offset + after.length - before.length
      : Math.min(offset, after.length - end);
  return splitsCharacter(after, at) ? at - 1 : at;
};

/** The text of `count` lines from line `from`, and where `position`, on one of them or before them, is in it. */
const textAt = (note: NoteText, from: number, count: number) => {
  const lines = note.lines.slice(from, from + count).map(({ text }) => text);
  return {
    text: lines.join("\n"),
    offsetOf: ({ line, column }: Position): number =>
      line < from
        ? 0
        : lines.slice(0, line - from).reduce((sum, each) => sum + each.length + 1, column),
  };
};

const followPosition = (
  before: NoteText,
  after: NoteText,
  { from, removed, inserted }: LineChange,
  position: Position,
  began: Position | undefined,
): Position => {
  const { line, column } = position;
  if (line < from) return position;
  if (line >= from + removed) return { line: line + inserted - removed, column };
  // As many lines as there were are the same ones: each by itself, whatever changed in the others.
  if (removed === inserted) {
    const at = began?.line === line ? began.column : undefined;
    return { line, column: offsetAfter(lineText(before, line), lineText(after, line), column, at) };
  }
  if (inserted === 0) {
    const last = lineCount(after) - 1;
    return from <= last
      ? { line: from, column: 0 }
      : { line: last, column: lineText(after, last).length };
  }
  const was = textAt(before, from, removed);
  const { text } = textAt(after, from, inserted);
  const at = offsetAfter(was.text, text, was.offsetOf(position), began && was.offsetOf(began));
  const lines = text.slice(0, at).split("\n");
  return { line: from + lines.length - 1, column: lines.at(-1)?.length ?? 0 };
};

/**
 * Where `selection` of `before` is in `after`, which `change` made of it: each
 * end with the text around it, moved as far as the lines and the characters
 * added or gone before it. For a view (in a pane, 窗格) whose caret is to stay
 * where it was as another one types. `began` is a place the change is known
 * not to begin after.
 */
export const followSelection = (
  before: NoteText,
  after: NoteText,
  change: LineChange,
  { anchor, focus }: Selection,
  began?: Position,
): Selection => ({
  anchor: followPosition(before, after, change, anchor, began),
  focus: followPosition(before, after, change, focus, began),
});

/** A place an edit that took the selection `before` to `after` did not begin after. */
export const beginningOf = (before: Selection, after: Selection): Position => {
  const { start } = orderedRange(before);
  const { start: other } = orderedRange(after);
  return comparePositions(start, other) <= 0 ? start : other;
};
