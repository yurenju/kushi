/**
 * How long a note, or what is selected of it, is: its words (字數) and its
 * characters (字元數), of the text as it reads (read-text.ts).
 */
import { lineCount, lineText, type NoteText } from "./note-text.ts";
import { keptOfLines, readPartsOf } from "./read-text.ts";
import { orderedRange, type Selection } from "./selection.ts";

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

/** Line `index` of `note` from the column `from` to `to`, counted. */
const countPart = (note: NoteText, index: number, from: number, to: number): TextCount => {
  const read = readPartsOf(note, index).map(({ text, column }) =>
    column === undefined
      ? text
      : text.slice(Math.max(from - column, 0), Math.max(Math.min(to - column, text.length), 0)),
  );
  return countText(read.join(""));
};

const countWholeLine = keptOfLines((note, index) =>
  countPart(note, index, 0, lineText(note, index).length),
);

const countLine = (note: NoteText, index: number): TextCount =>
  lineText(note, index) === "" ? NOTHING : countWholeLine(note, index);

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
