import { panic, unreachable } from "../../lib/result/index.ts";
import { scanBlocks } from "./blocks.ts";
import { type NoteText, type Line, type LineEnding, lineAt, parseNoteText } from "./note-text.ts";
import {
  caret,
  comparePositions,
  isCollapsed,
  orderedRange,
  type Position,
  type Selection,
} from "./selection.ts";

/** Everything the editor knows about a note being edited: its text and where the selection is. */
export type EditorState = { readonly note: NoteText; readonly selection: Selection };

/** An editing intent, independent of the keys or events that produced it. */
export type Command =
  /**
   * Typing or pasting: replaces the selection. Newlines in `text` (LF or CRLF)
   * start new lines that take the note's own line ending.
   */
  | { readonly _tag: "InsertText"; readonly text: string }
  /**
   * Pasting plain text. A single URL pasted over a selection within one line
   * links the selected text to it, `[text](url)`; anything else is inserted
   * as `InsertText` would.
   */
  | { readonly _tag: "Paste"; readonly text: string }
  /** Enter: one newline, a line break within the paragraph. */
  | { readonly _tag: "InsertLineBreak" }
  /** Backspace: the selection, or the grapheme before the caret. */
  | { readonly _tag: "DeleteBackward" }
  /** Delete: the selection, or the grapheme after the caret. */
  | { readonly _tag: "DeleteForward" }
  /** Cut, or anything else that removes just the selection. */
  | { readonly _tag: "DeleteSelection" };

/**
 * Which lines an edit touched: lines `from` to `from + removed` of the old
 * note were replaced by lines `from` to `from + inserted` of the new one.
 * Every other line is unchanged, so the view redraws only these.
 */
export type LineChange = {
  readonly from: number;
  readonly removed: number;
  readonly inserted: number;
};

export type Edit = { readonly state: EditorState; readonly change: LineChange };

/** A state for `text`, with the caret at the start unless a selection is given. */
export const createState = (text: string, selection: Selection = caret(0, 0)): EditorState => {
  const note = parseNoteText(text);
  return { note, selection: checkedSelection(note, selection) };
};

/**
 * Moves the selection without changing the text, for example after the
 * browser moved the caret. A position outside the note is a defect.
 */
export const setSelection = (state: EditorState, selection: Selection): EditorState => ({
  note: state.note,
  selection: checkedSelection(state.note, selection),
});

/** Selects the whole note, from its start to the end of its last line. */
export const selectAll = (state: EditorState): EditorState => {
  const last = state.note.lines.length - 1;
  return setSelection(state, {
    anchor: { line: 0, column: 0 },
    focus: { line: last, column: lineAt(state.note, last).text.length },
  });
};

export const applyCommand = (state: EditorState, command: Command): Edit => {
  const { note, selection } = state;
  const { start, end } = orderedRange(selection);
  switch (command._tag) {
    case "InsertText":
      return replaceRange(note, start, end, command.text);
    case "Paste":
      return replaceRange(note, start, end, pastedText(state, command.text));
    case "InsertLineBreak":
      return replaceRange(note, start, end, preferredEnding(note));
    case "DeleteSelection":
      return replaceRange(note, start, end, "");
    case "DeleteBackward":
      return isCollapsed(selection)
        ? deleteRange(state, positionBefore(note, start), start)
        : replaceRange(note, start, end, "");
    case "DeleteForward":
      return isCollapsed(selection)
        ? deleteRange(state, start, positionAfter(note, start))
        : replaceRange(note, start, end, "");
    default:
      return unreachable(command);
  }
};

/** The raw text the selection covers, line endings included; empty for a caret. */
export const selectedText = (state: EditorState): string => {
  const { start, end } = orderedRange(state.selection);
  const lines = state.note.lines.slice(start.line, end.line + 1);
  return lines
    .map((line, i) => {
      const from = i === 0 ? start.column : 0;
      return i === lines.length - 1
        ? line.text.slice(from, end.column)
        : line.text.slice(from) + line.ending;
    })
    .join("");
};

/** A pasted URL: `http://` or `https://`, then no whitespace. */
const PASTED_URL = /^https?:\/\/\S+$/;

/**
 * What pasting `text` writes in place of the selection: a link around the
 * selected text when `text` is a single URL and the selection is a
 * non-empty part of one line outside a code block, otherwise `text` itself.
 */
const pastedText = (state: EditorState, text: string): string => {
  const { start, end } = orderedRange(state.selection);
  const url = text.trim();
  if (isCollapsed(state.selection) || start.line !== end.line || !PASTED_URL.test(url)) {
    return text;
  }
  // Only now scan the whole note, so ordinary pastes stay cheap.
  if (scanBlocks(state.note)[start.line] !== undefined) return text;
  return `[${selectedText(state)}](${linkDestination(url)})`;
};

/**
 * A URL as a link destination. Bare, unless its parentheses do not balance
 * (or it holds `<` or `>`), which would end the link early: then in `<` `>`.
 */
const linkDestination = (url: string): string => {
  let depth = 0;
  for (const char of url) {
    if (char === "(") depth += 1;
    if (char === ")") depth -= 1;
    if (depth < 0 || char === "<" || char === ">") break;
  }
  return depth === 0 && !/[<>]/.test(url)
    ? url
    : `<${url.replaceAll(/[<>]/g, encodeURIComponent)}>`;
};

const unchanged = (state: EditorState): Edit => ({
  state,
  change: { from: state.selection.focus.line, removed: 0, inserted: 0 },
});

const deleteRange = (state: EditorState, start: Position, end: Position): Edit =>
  comparePositions(start, end) === 0 ? unchanged(state) : replaceRange(state.note, start, end, "");

/** Replaces the text from `start` to `end` with `text` and puts the caret after it. */
const replaceRange = (note: NoteText, start: Position, end: Position, text: string): Edit => {
  const before = lineAt(note, start.line).text.slice(0, start.column);
  const endLine = lineAt(note, end.line);
  const after = endLine.text.slice(end.column);
  const pieces = text.split(/\r\n|\n/);
  const ending = preferredEnding(note);
  const lastIndex = pieces.length - 1;
  const replacement: Line[] = pieces.map((piece, i) => ({
    text: (i === 0 ? before : "") + piece + (i === lastIndex ? after : ""),
    ending: i === lastIndex ? endLine.ending : ending,
  }));
  const lines = note.lines.toSpliced(start.line, end.line - start.line + 1, ...replacement);
  const lastPiece = pieces[lastIndex] ?? "";
  const column = lastPiece.length + (lastIndex === 0 ? before.length : 0);
  return {
    state: { note: { lines }, selection: caret(start.line + lastIndex, column) },
    change: { from: start.line, removed: end.line - start.line + 1, inserted: pieces.length },
  };
};

/** The line ending new lines get: the first one the note uses, or LF for a one-line note. */
const preferredEnding = (note: NoteText): LineEnding =>
  note.lines.find((line) => line.ending !== "")?.ending ?? "\n";

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** Grapheme boundaries of `text`, including 0 and `text.length`. */
const boundaries = (text: string): number[] => [
  ...Array.from(graphemes.segment(text), (segment) => segment.index),
  text.length,
];

/** One grapheme back, or the end of the previous line from a line's start. */
const positionBefore = (note: NoteText, position: Position): Position => {
  if (position.column > 0) {
    const text = lineAt(note, position.line).text;
    const column = boundaries(text).findLast((boundary) => boundary < position.column) ?? 0;
    return { line: position.line, column };
  }
  if (position.line === 0) return position;
  return { line: position.line - 1, column: lineAt(note, position.line - 1).text.length };
};

/** One grapheme forward, or the start of the next line from a line's end. */
const positionAfter = (note: NoteText, position: Position): Position => {
  const text = lineAt(note, position.line).text;
  if (position.column < text.length) {
    const column = boundaries(text).find((boundary) => boundary > position.column) ?? text.length;
    return { line: position.line, column };
  }
  if (position.line === note.lines.length - 1) return position;
  return { line: position.line + 1, column: 0 };
};

const checkedSelection = (note: NoteText, selection: Selection): Selection => {
  for (const { line, column } of [selection.anchor, selection.focus]) {
    const text = lineAt(note, line).text;
    if (!Number.isInteger(column) || column < 0 || column > text.length) {
      panic(`column ${column} is outside line ${line} (${text.length} code units)`);
    }
  }
  return selection;
};
