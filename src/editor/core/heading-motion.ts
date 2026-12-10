import { scanBlocks } from "./blocks.ts";
import { headingMarkEnd } from "./line-description.ts";
import { lineCount, lineText, type NoteText } from "./note-text.ts";
import { comparePositions, orderedRange, type Position, type Selection } from "./selection.ts";

/**
 * Where the heading opening mark of line `line` ends, or undefined when the
 * line is not a heading. A `#` line inside a block (a code block or the
 * frontmatter) is not a heading. The note is scanned for blocks only when the
 * text looks like a heading.
 */
export const headingMarkEndAt = (note: NoteText, line: number): number | undefined => {
  const markEnd = headingMarkEnd(lineText(note, line));
  if (markEnd === undefined) return undefined;
  return scanBlocks(note)[line] === undefined ? markEnd : undefined;
};

/**
 * Where ArrowLeft (backward) or ArrowRight (forward) moves the caret from
 * `position` when the move ends inside a heading's opening mark (its `#`s
 * and spaces, up to the start of its text): every column of the mark is one
 * stop, and forward from the end of a line enters the heading after it at
 * column 0. Undefined for every other move, which the browser makes.
 */
export const stepInHeadingMark = (
  note: NoteText,
  position: Position,
  direction: "backward" | "forward",
): Position | undefined => {
  const { line, column } = position;
  const text = lineText(note, line);
  if (direction === "forward" && column === text.length && line + 1 < lineCount(note)) {
    const entersHeading = headingMarkEndAt(note, line + 1) !== undefined;
    return entersHeading ? { line: line + 1, column: 0 } : undefined;
  }
  const markEnd = headingMarkEndAt(note, line);
  if (markEnd === undefined) return undefined;
  const next = direction === "backward" ? column - 1 : column + 1;
  return column <= markEnd && next >= 0 && next <= markEnd ? { line, column: next } : undefined;
};

/**
 * Where Home moves the caret on a heading's first visual line: from the
 * heading text to the start of the text, and from there or from inside the
 * mark to column 0. Undefined when the line is not a heading.
 */
export const headingLineStart = (text: string, column: number): number | undefined => {
  const markEnd = headingMarkEnd(text);
  if (markEnd === undefined) return undefined;
  return column > markEnd ? markEnd : 0;
};

/**
 * The heading lines that show their raw `#`s instead of the level marker:
 * the one whose mark the caret (the selection's focus) is in or right after,
 * and every one whose mark the selection covers, even in part. In order.
 */
export const headingsShowingSource = (note: NoteText, selection: Selection): number[] => {
  const { start, end } = orderedRange(selection);
  const lines: number[] = [];
  let blocks: ReturnType<typeof scanBlocks> | undefined;
  for (let line = start.line; line <= end.line; line++) {
    const markEnd = headingMarkEnd(lineText(note, line));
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
