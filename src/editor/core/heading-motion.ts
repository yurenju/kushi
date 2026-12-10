import { scanBlocks } from "./blocks.ts";
import { openingMarkEnd } from "./line-description.ts";
import { lineCount, lineText, type NoteText } from "./note-text.ts";
import { comparePositions, orderedRange, type Position, type Selection } from "./selection.ts";

/**
 * How the caret moves through the opening marks of headings and tasks (see
 * `openingMarkEnd`), which are hidden until the caret reaches them, and
 * which lines show theirs.
 */

/**
 * Where the opening mark of line `line` ends, or undefined when the line is
 * neither a heading nor a task. A `#` or `- [ ]` line inside a block (a code
 * block or the frontmatter) has none. The note is scanned for blocks only
 * when the text looks like one.
 */
export const openingMarkEndAt = (note: NoteText, line: number): number | undefined => {
  const markEnd = openingMarkEnd(lineText(note, line));
  if (markEnd === undefined) return undefined;
  return scanBlocks(note)[line] === undefined ? markEnd : undefined;
};

/**
 * Where ArrowLeft (backward) or ArrowRight (forward) moves the caret from
 * `position` when the move ends inside an opening mark (up to the start of
 * the line's text): every column of the mark is one stop, and forward from
 * the end of a line enters the heading or task after it at column 0. Undefined for every other move, which the browser makes.
 */
export const stepInOpeningMark = (
  note: NoteText,
  position: Position,
  direction: "backward" | "forward",
): Position | undefined => {
  const { line, column } = position;
  const text = lineText(note, line);
  if (direction === "forward" && column === text.length && line + 1 < lineCount(note)) {
    const entersMark = openingMarkEndAt(note, line + 1) !== undefined;
    return entersMark ? { line: line + 1, column: 0 } : undefined;
  }
  const markEnd = openingMarkEndAt(note, line);
  if (markEnd === undefined) return undefined;
  const next = direction === "backward" ? column - 1 : column + 1;
  return column <= markEnd && next >= 0 && next <= markEnd ? { line, column: next } : undefined;
};

/**
 * Where Home moves the caret on the first visual line of a heading or task:
 * from its text to the start of the text, and from there or from inside the
 * mark to column 0. Undefined when the line has no opening mark.
 */
export const openingMarkLineStart = (text: string, column: number): number | undefined => {
  const markEnd = openingMarkEnd(text);
  if (markEnd === undefined) return undefined;
  return column > markEnd ? markEnd : 0;
};

/**
 * The lines that show their opening mark's source (a heading's `#`s instead
 * of the level marker, a task's `- [ ]` instead of the box): the one whose
 * mark the caret (the selection's focus) is in or right after, and every one
 * whose mark the selection covers, even in part. In order.
 */
export const linesShowingSource = (note: NoteText, selection: Selection): number[] => {
  const { start, end } = orderedRange(selection);
  const lines: number[] = [];
  let blocks: ReturnType<typeof scanBlocks> | undefined;
  for (let line = start.line; line <= end.line; line++) {
    const markEnd = openingMarkEnd(lineText(note, line));
    if (markEnd === undefined) continue;
    blocks ??= scanBlocks(note);
    if (blocks[line] !== undefined) continue;
    const caretInMark = selection.focus.line === line && selection.focus.column <= markEnd;
    const covered =
      comparePositions(start, { line, column: markEnd }) < 0 &&
      comparePositions(end, { line, column: 0 }) > 0;
    if (caretInMark || covered) lines.push(line);
  }
  return lines;
};
