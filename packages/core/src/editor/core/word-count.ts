/**
 * How long a note, or what is selected of it, is: its words (字數) and its
 * characters (字元數), of the text as it reads, without its Markdown marks,
 * its properties and the addresses of its links.
 */
import { calloutOpeningAt, describeNoteLine, noteContextOf, tableAt } from "./note-context.ts";
import { type Line, lineAt, lineCount, lineText, type NoteText } from "./note-text.ts";
import type { Span, SpanRole } from "./line-description.ts";
import { orderedRange, type Selection } from "./selection.ts";
import { describeTableRow, rowPartOf } from "./tables.ts";

export type TextCount = { readonly words: number; readonly characters: number };

const NOTHING: TextCount = { words: 0, characters: 0 };

const words = new Intl.Segmenter(undefined, { granularity: "word" });
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** Written with no spaces between the words: each character counts as one. `ー` is of no one script. */
const COUNTED_EACH = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]/u;

/**
 * The words in what the browser takes for one word. In Chinese and Japanese
 * that is a guess from a dictionary, another in each browser: there it only
 * tells the text from what is around it, and each character is a word.
 */
const wordsIn = (segment: string): number => {
  if (!COUNTED_EACH.test(segment)) return 1;
  let count = 0;
  let inWord = false;
  for (const { segment: character } of graphemes.segment(segment)) {
    const each = COUNTED_EACH.test(character);
    if (each || !inWord) count += 1;
    inWord = !each;
  }
  return count;
};

/** `text` as it is: a Chinese or Japanese character is a word, and so is any other word or number; every character but white space counts. */
export const countText = (text: string): TextCount => {
  let count = 0;
  for (const { segment, isWordLike } of words.segment(text)) {
    // Firefox says that a Chinese word before a space or punctuation is none.
    if (isWordLike === true || COUNTED_EACH.test(segment)) count += wordsIn(segment);
  }
  let characters = 0;
  for (const { segment } of graphemes.segment(text)) {
    if (/\S/.test(segment)) characters += 1;
  }
  return { words: count, characters };
};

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

/** Line `index` of `note` from the column `from` to `to`, counted. */
const countPart = (note: NoteText, index: number, from: number, to: number): TextCount => {
  const text = lineText(note, index);
  const read = spansOf(note, index).map((span) =>
    READ.has(span.role)
      ? text.slice(Math.max(span.from, from), Math.max(from, Math.min(span.to, to)))
      : WITHIN_WORDS.has(span.role)
        ? ""
        : " ",
  );
  return countText(read.join(""));
};

/** What of the lines around it a line's count depends on. */
const placeOf = (note: NoteText, index: number): string => {
  const { block, part } = noteContextOf(note).blocks[index] ?? {};
  const table = tableAt(note, index);
  const row = table && [table.alignments.length, rowPartOf(table, index)];
  return [block, part, row, calloutOpeningAt(note, index) !== undefined].join();
};

/** An edit keeps the lines it does not change, so only those it does are counted again. */
const counted = new WeakMap<Line, { readonly place: string; readonly count: TextCount }>();

const countLine = (note: NoteText, index: number): TextCount => {
  const line = lineAt(note, index);
  if (line.text === "") return NOTHING;
  const place = placeOf(note, index);
  const before = counted.get(line);
  if (before?.place === place) return before.count;
  const count = countPart(note, index, 0, line.text.length);
  counted.set(line, { place, count });
  return count;
};

const sum = (counts: readonly TextCount[]): TextCount => {
  let [all, characters] = [0, 0];
  for (const count of counts) {
    all += count.words;
    characters += count.characters;
  }
  return { words: all, characters };
};

export const countNote = (note: NoteText): TextCount =>
  sum(note.lines.map((_, index) => countLine(note, index)));

/** What `selection` takes in of `note`, counted as the note is. */
export const countSelected = (note: NoteText, selection: Selection): TextCount => {
  const { start, end } = orderedRange(selection);
  const counts: TextCount[] = [];
  for (let index = start.line; index <= Math.min(end.line, lineCount(note) - 1); index += 1) {
    const { length } = lineText(note, index);
    const from = index === start.line ? start.column : 0;
    const to = index === end.line ? end.column : length;
    counts.push(
      from === 0 && to === length ? countLine(note, index) : countPart(note, index, from, to),
    );
  }
  return sum(counts);
};
