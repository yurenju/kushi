import {
  describeLine,
  type LineDescription,
  listIndentUnit,
  type TextRange,
} from "./line-description.ts";
import { type BlockLine, scanBlocks } from "./blocks.ts";
import type { NoteText } from "./note-text.ts";

/**
 * The marks a line starts with that Enter and Shift+Enter carry onto the
 * next line. Each kind of line that continues (list items, task lines;
 * quotes later) adds a case to `itemMarksOf`.
 */
export type ItemMarks = {
  /** Where the line's content starts, after its indent, marker and spaces. */
  readonly contentFrom: number;
  /**
   * What Enter starts the next item with, or undefined when Enter is just a
   * newline here. An item with no content loses its marks instead.
   */
  readonly nextItem: string | undefined;
  /** What Shift+Enter starts a new line within the item with, so its text lines up. */
  readonly breakIndent: string;
};

/**
 * The marks that `text`, standing as line `index` of `note`, continues
 * with, or undefined for a line outside any item or inside a code block.
 * Of `note`, only the lines above `index` and the blocks around it are read.
 */
export const itemMarksOf = (note: NoteText, index: number, text: string): ItemMarks | undefined => {
  const context = listContextOf(note);
  const description = describeLine(text, context.unit, context.blocks[index]);
  if (description.kind === "list-continuation") {
    const contentFrom = description.spans[0]?.to ?? 0;
    return {
      contentFrom,
      nextItem: nextItemAfterContinuation(note, index, contentFrom, context),
      breakIndent: text.slice(0, contentFrom),
    };
  }
  if (!isItem(description)) return undefined;
  const { marker } = description;
  // Shift+Enter lines a task's next line up as it would a list item's: the box hangs like a marker.
  const breakFrom = description.kind === "task" ? description.box.from : contentFromOf(description);
  return {
    contentFrom: contentFromOf(description),
    nextItem: nextItemAfter(text, description),
    breakIndent: text.slice(0, marker.from) + blankedOut(text.slice(marker.from, breakFrom)),
  };
};

/** What describing a line needs from the rest of its note. */
type ListContext = {
  readonly unit: number;
  readonly blocks: readonly (BlockLine | undefined)[];
};

const listContextOf = (note: NoteText): ListContext => ({
  unit: listIndentUnit(note.lines.map((line) => line.text)),
  blocks: scanBlocks(note),
});

/** A line that starts an item: a list item or a task. */
type Item = Extract<LineDescription, { kind: "list-item" | "task" }>;

const isItem = (description: LineDescription): description is Item =>
  description.kind === "list-item" || description.kind === "task";

/** Where an item's content starts: after its marker, its box if it is a task, and the spaces after them. */
const contentFromOf = (item: Item): number => {
  const hanging = item.spans.find((span) => span.role === "hanging-space");
  return hanging?.to ?? (item.kind === "task" ? item.box.to : item.marker.to);
};

/**
 * What the item after `text` starts with: its indent, the next marker and
 * the same spaces. After a task, an unchecked one.
 */
const nextItemAfter = (text: string, item: Item): string => {
  const { marker } = item;
  const symbol = text.slice(marker.from, marker.to);
  const next = text.slice(0, marker.from) + (item.ordered ? nextNumber(symbol) : symbol);
  if (item.kind === "list-item") return next + text.slice(marker.to, contentFromOf(item));
  const afterBox = text.slice(item.box.to, contentFromOf(item));
  return `${next}${text.slice(marker.to, item.box.from)}[ ]${afterBox === "" ? " " : afterBox}`;
};

/**
 * The box of the task on line `index` of `note`, and whether it is checked,
 * or undefined when the line is not a task (or is inside a code block).
 */
export const taskBoxOf = (
  note: NoteText,
  index: number,
): { readonly box: TextRange; readonly checked: boolean } | undefined => {
  const context = listContextOf(note);
  const text = note.lines[index]?.text ?? "";
  const description = describeLine(text, context.unit, context.blocks[index]);
  return description.kind === "task"
    ? { box: description.box, checked: description.checked }
    : undefined;
};

/**
 * The next item after the item that line `index`, indented by `indent`
 * characters, continues: the nearest item above it that is indented less,
 * through other items, their continuations and blank lines. Undefined when
 * the line continues no item, such as indented text under a paragraph.
 */
const nextItemAfterContinuation = (
  note: NoteText,
  index: number,
  indent: number,
  { unit, blocks }: ListContext,
): string | undefined => {
  for (let above = index - 1; above >= 0; above--) {
    const text = note.lines[above]?.text ?? "";
    const description = describeLine(text, unit, blocks[above]);
    if (isItem(description)) {
      if (description.marker.from < indent) return nextItemAfter(text, description);
    } else if (description.kind !== "list-continuation" && description.kind !== "blank") {
      return undefined;
    }
  }
  return undefined;
};

/** The ordered list marker after `marker`: `9)` becomes `10)`. */
const nextNumber = (marker: string): string =>
  `${Number.parseInt(marker.slice(0, -1), 10) + 1}${marker.slice(-1)}`;

/** `text` as whitespace of the same width: tabs stay, everything else becomes a space. */
const blankedOut = (text: string): string => text.replaceAll(/[^\t]/g, " ");

const LEADING_SPACES = /^ */;

/**
 * The text one level of list indent is in `lines`: a tab when the first
 * indented item is indented with a tab, else as many spaces as
 * `listIndentUnit` finds (two when nothing is indented yet).
 */
const indentTextOf = (lines: readonly string[], { unit, blocks }: ListContext): string => {
  for (const [index, text] of lines.entries()) {
    const description = describeLine(text, unit, blocks[index]);
    if (isItem(description) && description.marker.from > 0) {
      if (text.startsWith("\t")) return "\t";
      break;
    }
  }
  return " ".repeat(unit);
};

/** One line after a change of indent, and how far its text moved (negative when left). */
export type Reindented = { readonly text: string; readonly shift: number };

/**
 * Lines `from` to `to` of `note` indented (`direction` 1) or outdented (-1)
 * by one level, or undefined when none of them is a list item: then Tab is
 * not the editor's to handle. Only items and the lines that continue them
 * move; other lines come back as they are.
 */
export const reindentItems = (
  note: NoteText,
  from: number,
  to: number,
  direction: 1 | -1,
): Reindented[] | undefined => {
  const all = note.lines.map((line) => line.text);
  const context = listContextOf(note);
  const { unit } = context;
  const touched = all.slice(from, to + 1);
  const kinds = touched.map((text, i) => describeLine(text, unit, context.blocks[from + i]).kind);
  if (!kinds.includes("list-item") && !kinds.includes("task")) return undefined;
  const indent = indentTextOf(all, context);
  return touched.map((text, i) => {
    const kind = kinds[i];
    if (kind !== "list-item" && kind !== "task" && kind !== "list-continuation") {
      return { text, shift: 0 };
    }
    if (direction === 1) return { text: indent + text, shift: indent.length };
    const removed = text.startsWith("\t")
      ? 1
      : Math.min(unit, LEADING_SPACES.exec(text)?.[0].length ?? 0);
    return { text: text.slice(removed), shift: -removed };
  });
};
