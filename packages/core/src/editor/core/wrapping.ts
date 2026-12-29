/**
 * Typing a symbol such as `*` or `「` over selected text puts it on both
 * sides of the text rather than in its place. An input method for Chinese
 * writes them full-width; Markdown's are always written half-width.
 */
import type { Edit, EditorState } from "./edit-intents.ts";
import type { TextRange } from "./inline.ts";
import type { SpanRole } from "./line-description.ts";
import { describeNoteLine, noteContextOf, tablesOf } from "./note-context.ts";
import { lineText, type NoteText } from "./note-text.ts";
import { HANGING_ROLES } from "./opening-mark.ts";
import { isCollapsed, orderedRange, type Position, type Selection } from "./selection.ts";
import { cellAt, sameCell } from "./table-cells.ts";
import { wrappedInCell } from "./table-editing.ts";
import type { Table } from "./tables.ts";

/** What one symbol typed becomes. */
type Pair = {
  /** What is written before the text and after it. */
  readonly open: string;
  readonly close: string;
  /** What closes the symbol as it was typed, to be shown while it is composed. */
  readonly preview: string;
  /** Whether it goes around the text of each line, as no format spans two, rather than once around it all. */
  readonly perLine: boolean;
};

const format = (mark: string, close = mark) => ({ open: mark, close, perLine: true });

/* oxlint-disable kushi/no-untranslated-text -- symbols that are typed and written in notes, whatever the language */
const PAIRS: ReadonlyMap<string, Pair> = new Map([
  ["「", { open: "「", close: "」", preview: "」", perLine: false }],
  ["『", { ...format("[", "]"), preview: "』" }],
  ["[", { ...format("[", "]"), preview: "]" }],
  ["［", { ...format("[", "]"), preview: "］" }],
  ["【", { ...format("[", "]"), preview: "】" }],
  ...[
    ["*", "＊"],
    ["~", "～"],
    ["=", "＝"],
    ["`", "｀"],
  ].flatMap(([mark = "", wide = ""]) =>
    [mark, wide].map((typed) => [typed, { ...format(mark), preview: typed }] as const),
  ),
]);
/* oxlint-enable kushi/no-untranslated-text */

/** The pairs `typed` stands for, or undefined unless all of it, and something, is such symbols. */
const pairsOf = (typed: string): readonly Pair[] | undefined => {
  const pairs = Array.from(typed, (character) => PAIRS.get(character));
  return pairs.length > 0 && pairs.every((pair) => pair !== undefined) ? pairs : undefined;
};

const opening = (pairs: readonly Pair[]): string => pairs.map(({ open }) => open).join("");

const closing = (pairs: readonly Pair[]): string =>
  pairs
    .toReversed()
    .map(({ close }) => close)
    .join("");

/** What to show after the text while `typed` is composed before it: nothing unless all of it wraps the text. */
export const closingPreview = (typed: string): string =>
  (pairsOf(typed) ?? [])
    .toReversed()
    .map(({ preview }) => preview)
    .join("");

/** `range` of `text` without the spaces at its ends, undefined when nothing else is in it. */
const trimmed = (text: string, { from, to }: TextRange): TextRange | undefined => {
  const inside = text.slice(from, to);
  const start = from + inside.length - inside.trimStart().length;
  const end = from + inside.trimEnd().length;
  return start < end ? { from: start, to: end } : undefined;
};

/** What a line starts with that is not its text. */
const isLineStart = (role: SpanRole): boolean => HANGING_ROLES.has(role) || role === "callout-mark";

/** Where the text of line `line` starts, or undefined when it has none, as a divider. */
const textStartOf = (note: NoteText, line: number): number | undefined => {
  const { kind, spans } = describeNoteLine(note, line);
  return kind === "divider" ? undefined : spans.find(({ role }) => !isLineStart(role))?.from;
};

/** What closes each mark written before the text, and what opens each after it. */
const CLOSES: ReadonlyMap<string, string> = new Map(
  Array.from(PAIRS.values()).map(({ open, close }) => [open, close]),
);
const OPENS: ReadonlyMap<string, string> = new Map(
  Array.from(PAIRS.values()).map(({ open, close }) => [close, open]),
);
/** The marks written once around it all, which are no format. */
const AROUND_ALL: ReadonlySet<string> = new Set(
  Array.from(PAIRS.values()).flatMap(({ open, close, perLine }) => (perLine ? [] : [open, close])),
);

/** A line's quote marks and list marker, without a box. */
const LINE_MARKS = /^[ \t>]*(?:(?:[-*+]|\d+[.)])[ \t]+)?/;

/**
 * Where the selected text on line `line` can start. Text that a `[` or a `*`
 * was put around may read as what a line starts with (`[x]` as a task's box,
 * `[!note]` as a callout's type, `***` as a divider): it is text all the same.
 */
const selectableFrom = (note: NoteText, line: number, start: Position, end: Position) => {
  const text = lineText(note, line);
  const before = lineText(note, start.line).charAt(start.column - 1);
  const after = lineText(note, end.line).charAt(end.column);
  if (start.line === end.line) {
    return before !== "" && CLOSES.get(before) === after ? 0 : textStartOf(note, line);
  }
  const from = LINE_MARKS.exec(text)?.[0].length ?? 0;
  const isWrapped =
    before === "[" &&
    after === "]" &&
    /^\[[^\]]*[^\]\s][^\]]*\]$/.test(
      text.slice(from, line === end.line ? end.column + 1 : undefined),
    ) &&
    (line !== start.line || start.column === from + 1);
  return isWrapped ? from : textStartOf(note, line);
};

/** The text to wrap on one line. */
type Piece = TextRange & { readonly line: number };

/**
 * The selected text on each line that has any, but for the spaces around it
 * and what the line starts with. None where a symbol only replaces the
 * selection: a caret, spaces alone, anything in a code block or the
 * frontmatter, and a table unless all of it is in one cell.
 */
const selectedPieces = ({ note, selection }: EditorState): readonly Piece[] => {
  if (isCollapsed(selection)) return [];
  const { start, end } = orderedRange(selection);
  if (start.beyond !== undefined || end.beyond !== undefined) return [];
  // A line it only reaches the edge of has nothing selected.
  const isPast = start.line < end.line && start.column === lineText(note, start.line).length;
  const first = start.line + (isPast ? 1 : 0);
  const last = end.line > first && end.column === 0 ? end.line - 1 : end.line;
  const { blocks, tables } = noteContextOf(note);
  for (let line = first; line <= last; line++) {
    if (blocks[line] !== undefined) return [];
    if (tables.at[line] !== undefined && !isInOneCell(note, start, end)) return [];
  }
  const pieces: Piece[] = [];
  for (let line = first; line <= last; line++) {
    const text = lineText(note, line);
    const textStart = selectableFrom(note, line, start, end);
    if (textStart === undefined) continue;
    const from = Math.max(textStart, line === start.line ? start.column : 0);
    const to = line === end.line ? end.column : text.length;
    const range = trimmed(text, { from, to });
    if (range !== undefined) pieces.push({ line, ...range });
  }
  return pieces;
};

const isInOneCell = (note: NoteText, start: Position, end: Position): boolean => {
  const tables = tablesOf(note);
  const place = cellAt(note, tables, start);
  return (
    place !== undefined &&
    sameCell(place, cellAt(note, tables, end)) &&
    // In its source an end can be beside the cell's own `|`s, too.
    place.cell.from < start.column &&
    end.column <= place.cell.to
  );
};

/** The text a symbol typed now would go around, from its start to its end; undefined where it would replace the selection. */
export const wrappedRange = (
  state: EditorState,
): { readonly start: Position; readonly end: Position } | undefined => {
  const pieces = selectedPieces(state);
  const [first] = pieces;
  const last = pieces.at(-1);
  return first === undefined || last === undefined
    ? undefined
    : {
        start: { line: first.line, column: first.from },
        end: { line: last.line, column: last.to },
      };
};

/** The marks of formats among `characters`, as far as they are all marks in `known`. */
const formatsIn = (characters: readonly string[], known: ReadonlyMap<string, string>): string[] => {
  const other = characters.findIndex((character) => !known.has(character));
  const marks = other === -1 ? characters : characters.slice(0, other);
  return marks.filter((mark) => !AROUND_ALL.has(mark));
};

/** The marks of formats right before column `column`, outermost first. */
const marksBefore = (text: string, column: number): string =>
  formatsIn(Array.from(text.slice(0, column)).toReversed(), CLOSES)
    .toReversed()
    .join("");

/** The marks of formats right from column `column` on, outermost last. */
const marksAfter = (text: string, column: number): string =>
  formatsIn(Array.from(text.slice(column)), OPENS).join("");

/** `marks` on the other side of the text, by `pairs`. */
const mirrored = (marks: string, pairs: ReadonlyMap<string, string>): string =>
  Array.from(marks, (mark) => pairs.get(mark) ?? mark)
    .toReversed()
    .join("");

/**
 * `pieces` without the marks that were put around each line before: of a
 * selection over several lines only its two ends are inside them, and what is
 * typed next goes inside them on every line.
 */
const insideMarks = (note: NoteText, pieces: readonly Piece[]): readonly Piece[] => {
  const [first] = pieces;
  const last = pieces.at(-1);
  if (first === undefined || last === undefined || first === last) return pieces;
  const before = marksBefore(lineText(note, first.line), first.from);
  const after = marksAfter(lineText(note, last.line), last.to);
  return pieces.map((piece) => {
    const text = lineText(note, piece.line).slice(piece.from, piece.to);
    // The innermost of those marks that this line has on its other side, or on both.
    const lengths = Array.from({ length: Math.max(before.length, after.length) }, (_, i) => i + 1);
    const taken = lengths.findLast((length) => {
      const open = piece === last ? mirrored(after.slice(0, length), OPENS) : before.slice(-length);
      const isOpen = piece === first || text.startsWith(open);
      const isClosed = piece === last || text.endsWith(mirrored(open, CLOSES));
      const both = piece === first || piece === last ? 1 : 2;
      return open.length === length && isOpen && isClosed && text.length > both * length;
    });
    if (taken === undefined) return piece;
    return {
      line: piece.line,
      from: piece.from + (piece === first ? 0 : taken),
      to: piece.to - (piece === last ? 0 : taken),
    };
  });
};

/**
 * `state` once `typed` goes around the selected text, which stays selected:
 * an undo step of its own. Undefined where `typed` is to replace the
 * selection, as any other text does. `tables` are those drawn as tables.
 */
export const wrapSelection = (
  state: EditorState,
  typed: string,
  tables: readonly Table[],
): Edit | undefined => {
  const pairs = pairsOf(typed);
  if (pairs === undefined) return undefined;
  const { note, selection } = state;
  const pieces = insideMarks(note, selectedPieces(state));
  const [first] = pieces;
  const last = pieces.at(-1);
  if (first === undefined || last === undefined) return undefined;
  const perLine = pairs.filter((pair) => pair.perLine);
  const written = new Map(
    pieces.map((piece) => {
      const open = opening(piece === first ? pairs : perLine);
      const close = closing(piece === last ? pairs : perLine);
      const text = lineText(note, piece.line);
      const place = cellAt(note, tables, { line: piece.line, column: piece.from });
      const line =
        place === undefined
          ? {
              text: `${text.slice(0, piece.from)}${open}${text.slice(piece.from, piece.to)}${close}${text.slice(piece.to)}`,
              from: piece.from + open.length,
              to: piece.to + open.length,
            }
          : wrappedInCell(text, place, piece, open, close);
      return [piece.line, line];
    }),
  );
  const start: Position = { line: first.line, column: written.get(first.line)?.from ?? first.from };
  const end: Position = { line: last.line, column: written.get(last.line)?.to ?? last.to };
  const isForward = orderedRange(selection).start === selection.anchor;
  const now: Selection = isForward ? { anchor: start, focus: end } : { anchor: end, focus: start };
  const lines = note.lines.map((line, index) => {
    const text = written.get(index)?.text;
    return text === undefined ? line : { ...line, text };
  });
  const count = last.line - first.line + 1;
  return {
    state: { note: { lines }, selection: now },
    change: { from: first.line, removed: count, inserted: count },
    alone: true,
  };
};
