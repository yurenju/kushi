import { panic, unreachable } from "../../lib/result/index.ts";
import { scanBlocks } from "./blocks.ts";
import { boundaries } from "./graphemes.ts";
import { boxCharOf, taskTextFrom } from "./line-description.ts";
import { composeChanges } from "./history.ts";
import { type ImagePlace, imagePlaceAt } from "./image-links.ts";
import { linkCompletion } from "./link-completion.ts";
import { itemMarksOf, reindentItems, taskBoxOf } from "./list-editing.ts";
import {
  type NoteText,
  type Line,
  type LineEnding,
  lineAt,
  serializeNoteText,
} from "./note-text.ts";
import {
  caret,
  comparePositions,
  isCollapsed,
  orderedRange,
  type Position,
  type Selection,
} from "./selection.ts";

import { copiedRange, type TableEdit, tableEditOf } from "./table-editing.ts";
import { tablesOf } from "./note-context.ts";
import { cellAt, cellEnd, sameCell, tableOn } from "./table-cells.ts";
import type { Table } from "./tables.ts";
import { parseNote, withLinkApart } from "./task-lines.ts";
import { wrapSelection } from "./wrapping.ts";

/** Everything the editor knows about a note being edited: its text and where the selection is. */
export type EditorState = { readonly note: NoteText; readonly selection: Selection };

/** An editing intent, independent of the keys or events that produced it. */
export type EditIntent =
  /**
   * Typing or pasting: replaces the selection. Newlines in `text` (LF or CRLF)
   * start new lines that take the note's own line ending. `typed`, as with a
   * keyboard or an input method, a symbol such as `*` or `「` goes on both
   * sides of the selected text instead (see wrapping.ts).
   */
  | { readonly _tag: "InsertText"; readonly text: string; readonly typed?: true }
  /**
   * Pasting plain text. A single URL pasted over a selection within one line
   * links the selected text to it, `[text](url)`; anything else is inserted
   * as `InsertText` would.
   */
  | { readonly _tag: "Paste"; readonly text: string }
  /**
   * Enter: one newline, a line break within the paragraph. In a list item it
   * starts the next item; on an empty item it removes the marker instead.
   * In a table it goes to the next row, and adds one after the last; after a
   * header row just typed, it makes the table.
   */
  | { readonly _tag: "InsertLineBreak" }
  /**
   * Shift+Enter: one newline. In a list item (quoted or not) the new line
   * stays in the item, indented so its text lines up with the item's;
   * in a table's cell it is a `<br>`; anywhere else, a plain quote line
   * included, it is just a newline.
   */
  | { readonly _tag: "InsertBreakInItem" }
  /**
   * Tab and Shift+Tab: one level more or less of indent for the list items
   * the selection touches, and the lines that continue them. Nothing changes
   * when it touches no item; see `indentsItems`. In a table they go from cell
   * to cell, and Tab in the last adds a row.
   */
  | { readonly _tag: "IndentItem" }
  | { readonly _tag: "OutdentItem" }
  /**
   * Clicking a task's box: checks or unchecks the task on `line`, swapping
   * the one character in its box (a space and an `x`). The selection stays
   * where it was. Nothing changes when the line is not a task.
   */
  | { readonly _tag: "ToggleTask"; readonly line: number }
  /** Backspace: the selection, or the grapheme before the caret. */
  | { readonly _tag: "DeleteBackward" }
  /** Delete: the selection, or the grapheme after the caret. */
  | { readonly _tag: "DeleteForward" }
  /** Cut, or anything else that removes just the selection. */
  | { readonly _tag: "DeleteSelection" }
  /**
   * Picking a link suggestion: the link name typed after `[[` becomes
   * `text`, the link is closed with `]]` and the caret goes after it (see
   * `linkCompletion`), its text the `title` of the note when that is not its
   * file name. Nothing changes when no link name is at the caret.
   */
  | { readonly _tag: "CompleteLink"; readonly text: string; readonly title?: string }
  /**
   * Pasting or dropping images: `embeds`, a link that draws each, go in place
   * of the selection, every one on a line of its own (see `imagePlaceAt`).
   */
  | { readonly _tag: "InsertImages"; readonly embeds: readonly string[] };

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

/** A line was linked to the task `id`, or, not `linked`, was until now (see task-lines.ts). */
export type TaskLinkChange = { readonly id: string; readonly linked: boolean };

export type Edit = {
  readonly state: EditorState;
  readonly change: LineChange;
  /** For an edit that turns a checkbox into a task line or back: the task goes and comes with it. */
  readonly taskLink?: TaskLinkChange;
  /** For an edit that is an undo step of its own, whatever its intent (see `EditKind`). */
  readonly alone?: true;
};

/** A state for `text`, with the caret at the start unless a selection is given. */
export const createState = (text: string, selection: Selection = caret(0, 0)): EditorState => {
  const note = parseNote(text);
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

/**
 * What `intent` makes of `state`. `tables` are those of the note's tables
 * that are drawn as tables, where an edit is one of a cell's text (see
 * table-editing.ts); in any other the rows are lines like all others.
 */
export const applyEditIntent = (
  state: EditorState,
  intent: EditIntent,
  tables: readonly Table[] = [],
): Edit => {
  const { note, selection } = state;
  const { start, end } = orderedRange(selection);
  if (intent._tag === "InsertText" && intent.typed === true) {
    const wrapped = wrapSelection(state, intent.text, tables);
    if (wrapped !== undefined) return wrapped;
  }
  const text = "text" in intent ? intent.text : "";
  const written = intent._tag === "Paste" ? pastedText(state, text, tables) : text;
  const inTables = tableEditOf(state, intent, tables, written);
  if (inTables !== undefined) return applyTableEdit(state, inTables);
  switch (intent._tag) {
    case "InsertText":
      return replaceRange(note, start, end, intent.text);
    case "Paste":
      return replaceRange(note, start, end, written);
    case "InsertLineBreak":
      return continueItem(note, start, end);
    case "InsertBreakInItem":
      return breakInItem(note, start, end);
    case "IndentItem":
      return reindent(state, 1);
    case "OutdentItem":
      return reindent(state, -1);
    case "ToggleTask":
      return toggleTask(state, intent.line);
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
    case "CompleteLink":
      return completeLink(state, intent.text, intent.title);
    case "InsertImages":
      return insertImages(state, intent.embeds, tables);
    default:
      return unreachable(intent);
  }
};

/** Makes `edit`: the rows it rewrites, each keeping its line ending, then the range it replaces. */
const applyTableEdit = (state: EditorState, edit: TableEdit): Edit => {
  const { rows, replace, caret: at, alone } = edit;
  const { note } = state;
  const touched = [...rows.keys()];
  const rewritten: NoteText =
    touched.length === 0
      ? note
      : {
          lines: note.lines.map((line, index) => {
            const text = rows.get(index);
            return text === undefined ? line : { ...line, text };
          }),
        };
  const replaced =
    replace === undefined
      ? undefined
      : replaceRange(rewritten, replace.from, replace.to, replace.text);
  const selection = at === undefined ? replaced?.state.selection : { anchor: at, focus: at };
  const now = replaced?.state.note ?? rewritten;
  if (replaced === undefined && touched.length === 0) {
    return unchanged({ note, selection: selection ?? state.selection });
  }
  const change = replaced?.change;
  const starts = [...touched, ...(change === undefined ? [] : [change.from])];
  const ends = [
    ...touched.map((line) => line + 1),
    ...(change === undefined ? [] : [change.from + change.removed]),
  ];
  const from = Math.min(...starts);
  const removed = Math.max(...ends) - from;
  return {
    state: { note: now, selection: selection ?? state.selection },
    change: { from, removed, inserted: removed + now.lines.length - note.lines.length },
    ...(alone === undefined ? {} : { alone }),
  };
};

/** `state` with what is selected gone, for images to take its place; undefined when nothing is. */
const clearedForImages = (state: EditorState, tables: readonly Table[]) => {
  if (isCollapsed(state.selection)) return undefined;
  const edit = applyEditIntent(state, { _tag: "DeleteSelection" }, tables);
  // One the caret is left in starts where it did: nothing before the selection changed.
  const left = tablesOf(edit.state.note).filter(({ from }) =>
    tables.some((table) => table.from === from),
  );
  return { edit, tables: left };
};

/** Where `InsertImages` puts images in `state`, `tables` being those drawn as tables. */
export const imagePlaceIn = (state: EditorState, tables: readonly Table[] = []): ImagePlace => {
  const cleared = clearedForImages(state, tables);
  const { note, selection } = cleared?.edit.state ?? state;
  return imagePlaceAt(note, cleared?.tables ?? tables, selection.focus);
};

/** Puts `embeds` where the selection is, once what is selected is gone. */
const insertImages = (
  state: EditorState,
  embeds: readonly string[],
  tables: readonly Table[],
): Edit => {
  if (embeds[0] === undefined) return unchanged(state);
  const cleared = clearedForImages(state, tables);
  if (cleared !== undefined) {
    const placed = insertImages(cleared.edit.state, embeds, cleared.tables);
    return { state: placed.state, change: composeChanges(state.note, cleared.edit, placed) };
  }
  const { note, selection } = state;
  const place = imagePlaceAt(note, tables, selection.focus);
  if (place.kind === "cell") {
    const { line, cell } = place.place;
    const { from, to } = cell.content;
    const apart = lineAt(note, line).text.slice(from, to).trim() === "" ? "" : " ";
    const at = cellEnd(line, cell);
    return applyEditIntent(
      { note, selection: { anchor: at, focus: at } },
      { _tag: "InsertText", text: apart + embeds.join(" ") },
      tables,
    );
  }
  const { line, on, prefix } = place;
  const { text } = lineAt(note, line);
  const end = { line, column: text.length };
  const apart = text.endsWith(">") ? " " : "";
  const [first, ...rest] = embeds;
  const written = rest.map((embed) => `\n${prefix}${embed}`).join("");
  return replaceRange(note, end, end, (on ? apart : `\n${prefix}`) + first + written);
};

const completeLink = (state: EditorState, text: string, title?: string): Edit => {
  const completion = linkCompletion(state, text, title);
  return completion === undefined
    ? unchanged(state)
    : replaceRange(state.note, completion.from, completion.to, completion.text);
};

/**
 * Whether Tab and Shift+Tab change the indent here: the selection touches a
 * list item. In one of `tables`, drawn as tables, they go from cell to cell.
 * Elsewhere Tab is left to the browser, which moves the focus.
 */
export const indentsItems = (state: EditorState, tables: readonly Table[] = []): boolean => {
  const { start, end } = orderedRange(state.selection);
  const table = tableOn(tables, start.line);
  if (table !== undefined && table === tableOn(tables, end.line)) return true;
  return reindentItems(state.note, start.line, end.line, 1) !== undefined;
};

/**
 * The raw text the selection covers, line endings included; empty for a
 * caret. A task line covered whole, but for its indent, has its ID too, and
 * in `tables`, drawn as tables, whole rows have all their `|`s.
 */
export const selectedText = (state: EditorState, tables: readonly Table[] = []): string => {
  const { start, end } = copiedRange(state.note, tables, state.selection);
  const lines = state.note.lines.slice(start.line, end.line + 1);
  return lines
    .map((line, i) => {
      const from = i === 0 ? start.column : 0;
      const to = i === lines.length - 1 ? end.column : line.text.length;
      const covered = line.text.slice(from, to);
      const whole = to === line.text.length && taskTextFrom(covered) !== undefined;
      return (
        covered + (whole ? (line.taskLink ?? "") : "") + (i === lines.length - 1 ? "" : line.ending)
      );
    })
    .join("");
};

/** A pasted URL: `http://` or `https://`, then no whitespace. */
const PASTED_URL = /^https?:\/\/\S+$/;

/**
 * What pasting `text` writes in place of the selection: a link around the
 * selected text when `text` is a single URL and the selection is a
 * non-empty part of one line, or of one cell of a table, outside a code block, otherwise `text` itself.
 * Only within one line, because links are found line by line: a link whose
 * text spans lines would never be drawn as one.
 */
const pastedText = (state: EditorState, text: string, tables: readonly Table[]): string => {
  const { start, end } = orderedRange(state.selection);
  const url = text.trim();
  if (isCollapsed(state.selection) || start.line !== end.line || !PASTED_URL.test(url)) {
    return text;
  }
  const cell = cellAt(state.note, tables, start);
  if (cell !== undefined && !sameCell(cell, cellAt(state.note, tables, end))) return text;
  // Only now scan the whole note, so ordinary pastes stay cheap.
  if (scanBlocks(state.note)[start.line] !== undefined) return text;
  return `[${selectedText(state)}](${linkDestination(url)})`;
};

/**
 * A URL as a link destination. Bare, unless its parentheses do not balance
 * (or it holds `<` or `>`), which would end the link early: then in `<` `>`.
 * The spec only asks for `[text](url)`; without the `<` `>` such a URL
 * would leave a broken link, so this goes a step further on purpose.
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
  const endLine = lineAt(note, end.line);
  const after = endLine.text.slice(end.column);
  const written = text.split(/\r\n|\n/);
  const lastIndex = written.length - 1;
  const first = withLinkApart({ text: written[0] ?? "", ending: "" });
  const startText = lineAt(note, start.line).text.slice(0, start.column);
  // A task line pasted in an empty item takes its place.
  const before = first.taskLink === undefined ? startText : startText.replace(EMPTY_ITEM, "$1");
  const pieces = written.map((piece, i) => {
    // One pasted in the middle of a line is only text, without its ID.
    const alone = (i > 0 || isBlank(before)) && (i < lastIndex || after.trim() === "");
    return alone ? piece : withLinkApart({ text: piece, ending: "" }).text;
  });
  const ending = preferredEnding(note);
  const replacement = withTaskLinks(
    pieces.map((piece, i) => ({
      text: (i === 0 ? before : "") + piece + (i === lastIndex ? after : ""),
      ending: i === lastIndex ? endLine.ending : ending,
    })),
    { before, after, start: lineAt(note, start.line), end: endLine },
  );
  const lines = note.lines.toSpliced(start.line, end.line - start.line + 1, ...replacement);
  const lastPiece = pieces[lastIndex] ?? "";
  const column = Math.min(
    lastPiece.length + (lastIndex === 0 ? before.length : 0),
    // Pasted with an ID, which is not in the text.
    replacement[lastIndex]?.text.length ?? 0,
  );
  return {
    state: { note: { lines }, selection: caret(start.line + lastIndex, column) },
    change: { from: start.line, removed: end.line - start.line + 1, inserted: pieces.length },
  };
};

/** Whether `text` is a checkbox, with something after its box if `titled`. */
const isCheckbox = (text: string, titled = false): boolean => {
  const from = taskTextFrom(text);
  return from !== undefined && (!titled || text.slice(from).trim() !== "");
};

/** Whether nothing is in `text`, a line's start, but the marks of quotes. */
const isBlank = (text: string): boolean => /^[ \t>]*$/.test(text);

/** A list item, in a quote or not, with nothing after its marker or its box; `$1` is what is before them. */
const EMPTY_ITEM = /^([ \t>]*)(?:[-*+]|\d+[.)])[ \t]+(?:\[.\][ \t]*)?$/;

/** A list item's marker, in a quote or not, and a box with nothing in it. */
const EMPTY_BOX = /^[ \t>]*(?:[-*+]|\d+[.)])[ \t]+\[\](?:[ \t]|$)/;

/** Whether `text` keeps the task it is linked to: a checkbox, or one whose box is being given another character. */
const keepsTask = (text: string): boolean => isCheckbox(text) || EMPTY_BOX.test(text);

/**
 * `lines`, which take the place of the lines from `start` to `end`, with the
 * tasks those were linked to. A task stays with its title: on the line that
 * keeps the start of it, or the one it all went to. A line that is no
 * checkbox any more is linked to none, and one pasted with an ID is. While
 * its box is empty it stays linked, so that `x` can be typed in it.
 */
const withTaskLinks = (
  lines: readonly Line[],
  replaced: {
    readonly before: string;
    readonly after: string;
    readonly start: Line;
    readonly end: Line;
  },
): readonly Line[] => {
  const { before, after, start, end } = replaced;
  const last = lines.length - 1;
  const whole = start === end && last > 0 && !isCheckbox(before, true) && isCheckbox(start.text);
  const endsIn = whole ? start : start === end ? undefined : end;
  return lines.map((line, index) => {
    if (!keepsTask(line.text)) return line;
    const first = index === 0 && !whole && keepsTask(before + (start === end ? after : ""));
    // Pasted over an empty task line: it is the pasted one's now.
    const pasted = isBlank(before) ? withLinkApart(line) : line;
    if (pasted.taskLink !== undefined) return pasted;
    const taskLink =
      (first ? start.taskLink : undefined) ?? (index === last ? endsIn?.taskLink : undefined);
    return taskLink === undefined ? withLinkApart(line) : { ...line, taskLink };
  });
};

/**
 * The text of the line the selection leaves behind once it is deleted, and
 * the item marks that line starts with.
 */
const joinedLine = (note: NoteText, start: Position, end: Position) => {
  const text =
    lineAt(note, start.line).text.slice(0, start.column) +
    lineAt(note, end.line).text.slice(end.column);
  return { text, marks: itemMarksOf(note, start.line, text) };
};

/**
 * Enter: replaces the selection with a newline that starts the next item.
 * Before an item's content the newline just pushes the item down a line.
 */
const continueItem = (note: NoteText, start: Position, end: Position): Edit => {
  const { text, marks } = joinedLine(note, start, end);
  const newline = preferredEnding(note);
  if (marks?.nextItem === undefined) return replaceRange(note, start, end, newline);
  if (/^[ \t]*$/.test(text.slice(marks.contentFrom))) {
    // An empty item: Enter takes its marks away, leaving the list or quote.
    const lineEnd = { line: end.line, column: lineAt(note, end.line).text.length };
    return replaceRange(note, { line: start.line, column: 0 }, lineEnd, marks.leftAs);
  }
  if (start.column < marks.contentFrom) return replaceRange(note, start, end, newline);
  return replaceRange(note, start, end, newline + marks.nextItem);
};

/** Shift+Enter: replaces the selection with a newline that stays inside the item. */
const breakInItem = (note: NoteText, start: Position, end: Position): Edit => {
  const { marks } = joinedLine(note, start, end);
  const newline = preferredEnding(note);
  if (marks?.breakIndent === undefined || start.column < marks.contentFrom) {
    return replaceRange(note, start, end, newline);
  }
  return replaceRange(note, start, end, newline + marks.breakIndent);
};

/**
 * Changes the character in the box of the task on `line`, keeping the
 * selection: an open task becomes done, a done or cancelled one open.
 */
const toggleTask = (state: EditorState, line: number): Edit => {
  const task = taskBoxOf(state.note, line);
  if (task === undefined) return unchanged(state);
  const toggledLine = lineAt(state.note, line);
  const { text } = toggledLine;
  const inside = task.box.from + 1;
  const toggled =
    text.slice(0, inside) +
    boxCharOf(task.state === "open" ? "done" : "open") +
    text.slice(inside + 1);
  return {
    state: {
      note: { lines: state.note.lines.with(line, { ...toggledLine, text: toggled }) },
      selection: state.selection,
    },
    change: { from: line, removed: 1, inserted: 1 },
  };
};

/** Tab (1) or Shift+Tab (-1): the selection keeps its place in the text that moved. */
const reindent = (state: EditorState, direction: 1 | -1): Edit => {
  const { note, selection } = state;
  const { start, end } = orderedRange(selection);
  const reindented = reindentItems(note, start.line, end.line, direction);
  if (reindented === undefined) return unchanged(state);
  const lines = note.lines.map((line, index) => {
    const changed = reindented[index - start.line];
    return changed === undefined ? line : { ...line, text: changed.text };
  });
  const moved = ({ line, column }: Position): Position => ({
    line,
    column: Math.max(0, column + (reindented[line - start.line]?.shift ?? 0)),
  });
  return {
    state: {
      note: { lines },
      selection: { anchor: moved(selection.anchor), focus: moved(selection.focus) },
    },
    change: { from: start.line, removed: reindented.length, inserted: reindented.length },
  };
};

/** The line ending new lines get: the first one the note uses, or LF for a one-line note. */
const preferredEnding = (note: NoteText): LineEnding =>
  note.lines.find((line) => line.ending !== "")?.ending ?? "\n";

/** One grapheme back, or the end of the previous line from a line's start. */
export const positionBefore = (note: NoteText, position: Position): Position => {
  if (position.column > 0) {
    const text = lineAt(note, position.line).text;
    const column = boundaries(text).findLast((boundary) => boundary < position.column) ?? 0;
    return { line: position.line, column };
  }
  if (position.line === 0) return position;
  return { line: position.line - 1, column: lineAt(note, position.line - 1).text.length };
};

/** One grapheme forward, or the start of the next line from a line's end. */
export const positionAfter = (note: NoteText, position: Position): Position => {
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

/** The note `text` with the box on `line` ticked, or its tick taken away; undefined where there is none. */
export const withTaskToggled = (text: string, line: number): string | undefined => {
  const state = createState(text);
  if (line >= state.note.lines.length || taskBoxOf(state.note, line) === undefined)
    return undefined;
  return serializeNoteText(applyEditIntent(state, { _tag: "ToggleTask", line }).state.note);
};
