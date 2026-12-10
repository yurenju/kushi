import { describeLine, type LineDescription, listIndentUnit } from "./line-description.ts";
import { type BlockLine, scanBlocks } from "./blocks.ts";
import type { NoteText } from "./note-text.ts";

/**
 * The marks a line starts with that Enter and Shift+Enter carry onto the
 * next line. Each kind of line that continues (list items and quotes now;
 * task lines later) adds a case to `itemMarksOf`.
 */
export type ItemMarks = {
  /** Where the line's content starts, after its indent, marker and spaces. */
  readonly contentFrom: number;
  /**
   * What Enter starts the next item with, or undefined when Enter is just a
   * newline here. An item with no content loses its marks instead.
   */
  readonly nextItem: string | undefined;
  /**
   * What an item with no content is left as when Enter takes its marks
   * away: nothing, or the `>`s of the quote a list item is in.
   */
  readonly leftAs: string;
  /** What Shift+Enter starts a new line within the item with, so its text lines up. */
  readonly breakIndent: string;
};

/** Where a line's quote marks end: after its last `>` and the space after it, or 0. */
const quoteEndOf = ({ spans }: LineDescription): number =>
  spans.findLast((span) => span.hangLevel !== undefined)?.to ?? 0;

/** Where a list item's content starts: after the spaces that follow its marker. */
const itemContentFrom = ({ marker, spans }: ListItem): number =>
  spans.find((span) => span.from === marker.to && span.role === "hanging-space")?.to ?? marker.to;

/**
 * The marks that `text`, standing as line `index` of `note`, continues
 * with, or undefined for a line outside any item or inside a code block.
 * Of `note`, only the lines above `index` and the blocks around it are read.
 */
export const itemMarksOf = (note: NoteText, index: number, text: string): ItemMarks | undefined => {
  const context = listContextOf(note);
  const description = describeLine(text, context.unit, context.blocks[index]);
  const quoteEnd = quoteEndOf(description);
  if (description.kind === "quote") {
    const marks = text.slice(0, quoteEnd);
    return { contentFrom: quoteEnd, nextItem: marks, leftAs: "", breakIndent: marks };
  }
  if (description.kind === "list-continuation") {
    const contentFrom =
      description.spans.find((span) => span.role === "hanging-space" && span.from >= quoteEnd)
        ?.to ?? quoteEnd;
    return {
      contentFrom,
      nextItem: nextItemAfterContinuation(note, index, contentFrom, context),
      leftAs: text.slice(0, quoteEnd),
      breakIndent: text.slice(0, contentFrom),
    };
  }
  if (description.kind !== "list-item") return undefined;
  const { marker } = description;
  const contentFrom = itemContentFrom(description);
  return {
    contentFrom,
    nextItem: nextItemAfter(text, description),
    leftAs: text.slice(0, quoteEnd),
    breakIndent: text.slice(0, marker.from) + blankedOut(text.slice(marker.from, contentFrom)),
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

type ListItem = Extract<LineDescription, { kind: "list-item" }>;

/** What the item after list item `text` starts with: its indent, the next marker and the same spaces. */
const nextItemAfter = (text: string, item: ListItem): string => {
  const { marker, ordered } = item;
  const symbol = text.slice(marker.from, marker.to);
  const contentFrom = itemContentFrom(item);
  return (
    text.slice(0, marker.from) +
    (ordered ? nextNumber(symbol) : symbol) +
    text.slice(marker.to, contentFrom)
  );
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
    if (description.kind === "list-item") {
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
    const quoteEnd = quoteEndOf(description);
    if (description.kind === "list-item" && description.marker.from > quoteEnd) {
      if (text[quoteEnd] === "\t") return "\t";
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
  const descriptions = touched.map((text, i) => describeLine(text, unit, context.blocks[from + i]));
  if (!descriptions.some(({ kind }) => kind === "list-item")) return undefined;
  const indent = indentTextOf(all, context);
  return touched.map((text, i) => {
    const description = descriptions[i];
    if (description?.kind !== "list-item" && description?.kind !== "list-continuation") {
      return { text, shift: 0 };
    }
    // In a quote, the indent goes after the `>`s.
    const quoteEnd = quoteEndOf(description);
    const marks = text.slice(0, quoteEnd);
    const rest = text.slice(quoteEnd);
    if (direction === 1) return { text: marks + indent + rest, shift: indent.length };
    const removed = rest.startsWith("\t")
      ? 1
      : Math.min(unit, LEADING_SPACES.exec(rest)?.[0].length ?? 0);
    return { text: marks + rest.slice(removed), shift: -removed };
  });
};
