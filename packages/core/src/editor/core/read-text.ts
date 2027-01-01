/**
 * What of a note is read: its text without its Markdown marks, its properties
 * and the addresses of its links. How long it is (word-count.ts) and which of
 * its words come back (repeated-words.ts) are both of this.
 */
import { calloutOpeningAt, describeNoteLine, noteContextOf, tableAt } from "./note-context.ts";
import type { Span, SpanRole } from "./line-description.ts";
import { lineAt, lineText, type NoteText } from "./note-text.ts";
import { describeTableRow, rowPartOf } from "./tables.ts";

/** What is read as it is written. */
const READ: ReadonlySet<SpanRole> = new Set<SpanRole>(["text", "link-separator"]);

/** What is hidden within a word: `[note](a.md)s` is one. */
const WITHIN_WORDS: ReadonlySet<SpanRole> = new Set<SpanRole>([
  "inline-mark",
  "link-mark",
  "cell-escape",
]);

const spansOf = (note: NoteText, index: number): readonly Span[] => {
  if (noteContextOf(note).blocks[index]?.block === "frontmatter") return [];
  const table = tableAt(note, index);
  return table === undefined
    ? describeNoteLine(note, index).spans
    : describeTableRow(note, table, index).cells.flatMap((cell) => cell.spans);
};

/** A part of what is read of a line: from the column `column` on, or with none a space that stands for a mark between words. */
export type ReadPart = { readonly text: string; readonly column?: number };

/** What is read of line `index`, in order. */
export const readPartsOf = (note: NoteText, index: number): readonly ReadPart[] => {
  const text = lineText(note, index);
  return spansOf(note, index).flatMap(({ role, from, to }): readonly ReadPart[] =>
    READ.has(role)
      ? [{ text: text.slice(from, to), column: from }]
      : WITHIN_WORDS.has(role)
        ? []
        : [{ text: " " }],
  );
};

/** What of the lines around it what is read of a line depends on. */
const placeOf = (note: NoteText, index: number): string => {
  const { block, part } = noteContextOf(note).blocks[index] ?? {};
  const table = tableAt(note, index);
  const row = table && [table.alignments.length, rowPartOf(table, index)];
  return [block, part, row, calloutOpeningAt(note, index) !== undefined].join();
};

/**
 * `of`, something of what is read of a line, known from then on: an edit keeps
 * the lines it does not change, so only those it does are asked about again.
 */
export const keptOfLines = <T>(
  of: (note: NoteText, index: number) => T,
): ((note: NoteText, index: number) => T) => {
  const kept = new WeakMap<object, { readonly place: string; readonly value: T }>();
  return (note, index) => {
    const line = lineAt(note, index);
    const place = placeOf(note, index);
    const before = kept.get(line);
    if (before?.place === place) return before.value;
    const value = of(note, index);
    kept.set(line, { place, value });
    return value;
  };
};
