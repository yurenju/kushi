/**
 * 重複的字詞 (Repeated Words): which words of a note, or runs of words, come
 * more than once, and where. It tells where they are, not whether that is bad.
 */
import type { Line, NoteText } from "./note-text.ts";
import { keptOfLines, readPartsOf } from "./read-text.ts";
import { orderedRange, type Selection } from "./selection.ts";

/** Where some text is: the columns `from` to `to` of a line, and how many characters are read before it. */
export type WordPlace = {
  readonly line: number;
  readonly from: number;
  readonly to: number;
  readonly at: number;
};

/** How many colours the marks have. */
export const WORD_COLOURS = 6;

export type RepeatedWord = {
  /** What tells it from another: the same in capitals or not. */
  readonly key: string;
  /** As it is written first. */
  readonly word: string;
  /** Everywhere it is in the note, in order. */
  readonly places: readonly WordPlace[];
  /** Those of them to mark: within reach of another one, or all of them. */
  readonly marked: readonly WordPlace[];
  /** Which of the `WORD_COLOURS` it has, from 0. */
  readonly colour: number;
};

export type RepeatedWordsOptions = {
  /** `near`, 100 字內重複: only those within `NEAR` of one another. `all`, 全文重複: wherever they are. */
  readonly within: "near" | "all";
  /** How often a word is in the note at least. */
  readonly atLeast: number;
};

/** How many characters apart two places still come back soon. */
const NEAR = 100;

/** How near two words are to have different colours, in characters. */
const SIDE_BY_SIDE = 80;

/** The most words in a run: none goes past punctuation, so only text without any has more. */
const LONGEST_RUN = 40;

/** What a run of words says no more with at its start or end. */
const PARTICLE =
  /^(?:的|了|是|在|與|也|就|都|而|但|我|你|他|她|它|著|到|跟|讓|有|會|把|對|被|從|時|後|前|中|上|這|那|又|更|很|說|及|或|和|當|裡|之|嗎|呢|吧|啊|的是)$/;

/** One word, as the browser's dictionary has it: a guess in Chinese and Japanese, another in each browser. */
type Word = { readonly key: string; readonly from: number; readonly to: number };

/** What is read of a line, and the words in it. */
type ReadLine = {
  readonly text: string;
  /** The parts of `text` that are the line's: where each starts in it, and at which column of the line. */
  readonly parts: readonly {
    readonly at: number;
    readonly column: number;
    readonly length: number;
  }[];
  /** The words, in runs with nothing between them. */
  readonly runs: readonly (readonly Word[])[];
};

const segmenter = new Intl.Segmenter(undefined, { granularity: "word" });

/** Firefox says that a Chinese word before a space or punctuation is none (`isWordLike`), so it goes by what is in it. */
const IS_WORD = /[\p{L}\p{N}]/u;

const runsIn = (text: string): readonly (readonly Word[])[] => {
  const runs: Word[][] = [];
  let run: Word[] = [];
  for (const { segment, index } of segmenter.segment(text)) {
    if (IS_WORD.test(segment)) {
      if (run.length === 0) runs.push(run);
      run.push({ key: segment.toLowerCase(), from: index, to: index + segment.length });
    } else if (run.length > 0) run = [];
  }
  return runs;
};

const readLine = keptOfLines((note: NoteText, index: number): ReadLine => {
  const parts: { at: number; column: number; length: number }[] = [];
  let text = "";
  for (const part of readPartsOf(note, index)) {
    if (part.column !== undefined && part.text !== "") {
      parts.push({ at: text.length, column: part.column, length: part.text.length });
    }
    // A mark between words ends a run as a line does, and nothing is found across it.
    text += part.column === undefined ? "\n" : part.text;
  }
  return { text, parts, runs: runsIn(text) };
});

/** Each line as it is read, and how much is read before it: the line breaks too. */
const readNote = (note: NoteText): readonly { readonly read: ReadLine; readonly at: number }[] => {
  let at = 0;
  return note.lines.map((_: Line, index) => {
    const read = readLine(note, index);
    const before = at;
    at += read.text.length + 1;
    return { read, at: before };
  });
};

/** How many characters are read of `note`, as `WordPlace.at` counts them. */
export const readLengthOf = (note: NoteText): number => {
  const last = readNote(note).at(-1);
  return last === undefined ? 0 : last.at + last.read.text.length;
};

/** The place of what is read from `from` to `to` of a line; undefined where nothing of the line itself is. */
const placeIn = (
  { read, at }: { readonly read: ReadLine; readonly at: number },
  line: number,
  from: number,
  to: number,
): WordPlace | undefined => {
  const first = read.parts.find((part) => from < part.at + part.length);
  const last = read.parts.findLast((part) => part.at < to);
  if (first === undefined || last === undefined) return undefined;
  return {
    line,
    from: first.column + Math.max(from - first.at, 0),
    to: last.column + Math.min(to - last.at, last.length),
    at: at + from,
  };
};

/** A run of words that comes more than once: where its words start, by their number in `Words`. */
type Found = { readonly key: string; readonly length: number; readonly starts: readonly number[] };

/** All the words of a note in order, and for each how many follow it with nothing between. */
type Words = {
  readonly all: readonly (Word & {
    readonly line: number;
    readonly at: number;
    readonly end: number;
  })[];
  readonly follow: readonly number[];
};

const wordsOf = (lines: ReturnType<typeof readNote>): Words => {
  const all: Words["all"][number][] = [];
  const follow: number[] = [];
  for (const [line, { read, at }] of lines.entries()) {
    for (const run of read.runs) {
      for (const [index, word] of run.entries()) {
        all.push({ ...word, line, at: at + word.from, end: at + word.to });
        follow.push(run.length - index);
      }
    }
  }
  return { all, follow };
};

/**
 * The runs of one word, then of two and so on, that are there `atLeast`
 * times. One that is holds only shorter ones that are, so each length looks
 * only where the last one found some.
 */
const runsThatComeBack = ({ all, follow }: Words, atLeast: number): readonly Found[][] => {
  const byLength: Found[][] = [];
  let candidates: readonly number[] = all.map((_, index) => index);
  /** The key of the run found at each word so far. */
  const keys = new Map<number, string>();
  for (let length = 1; length <= LONGEST_RUN && candidates.length > 0; length += 1) {
    const starts = new Map<string, number[]>();
    for (const start of candidates) {
      const last = all[start + length - 1];
      if (last === undefined || (follow[start] ?? 0) < length) continue;
      const key = (keys.get(start) ?? "") + last.key;
      const same = starts.get(key);
      if (same === undefined) starts.set(key, [start]);
      else same.push(start);
      keys.set(start, key);
    }
    const found: Found[] = [];
    const next: number[] = [];
    for (const [key, at] of starts) {
      if (at.length < atLeast) continue;
      found.push({ key, length, starts: at });
      next.push(...at);
    }
    byLength.push(found);
    candidates = next;
  }
  return byLength;
};

/** The key of the run of `length` words from `start` on. */
const keyOf = ({ all }: Words, start: number, length: number): string =>
  all
    .slice(start, start + length)
    .map(({ key }) => key)
    .join("");

/** Whether a run is worth telling of: two characters or more, and no particle around others. */
const saysSomething = ({ all }: Words, { key, length, starts: [start = 0] }: Found): boolean => {
  if (length === 1) return Array.from(key).length > 1 && !PARTICLE.test(key);
  const isParticle = (index: number) => PARTICLE.test(all[index]?.key ?? "");
  return !isParticle(start) && !isParticle(start + length - 1);
};

/** The runs worth telling of, but for those that only ever come as part of one longer one. */
const runsToTell = (words: Words, atLeast: number): readonly Found[] => {
  /** How often the longer run a run is in most often comes. */
  const within = new Map<string, number>();
  const told: Found[] = [];
  for (const runs of runsThatComeBack(words, atLeast).toReversed()) {
    for (const run of runs) {
      const around = within.get(run.key) ?? 0;
      const count = run.starts.length;
      const tells = saysSomething(words, run);
      if (tells && around < count) told.push(run);
      const [start] = run.starts;
      const most = tells ? count : around;
      if (run.length === 1 || start === undefined || most === 0) continue;
      for (const from of [start, start + 1]) {
        const key = keyOf(words, from, run.length - 1);
        within.set(key, Math.max(within.get(key) ?? 0, most));
      }
    }
  }
  return told;
};

/** Those of `places` within `NEAR` of the one before or after. */
const nearOnes = (places: readonly WordPlace[]): readonly WordPlace[] => {
  const isNear = (a: WordPlace | undefined, b: WordPlace | undefined) =>
    a !== undefined && b !== undefined && b.at - a.at <= NEAR;
  return places.filter(
    (place, index) => isNear(places[index - 1], place) || isNear(place, places[index + 1]),
  );
};

/** Gives each word a colour: the one it had in `before`, or else the one the marks beside its own have least of. */
const withColours = (
  words: readonly Omit<RepeatedWord, "colour">[],
  before: readonly RepeatedWord[],
): readonly RepeatedWord[] => {
  const colours = new Map(before.map(({ key, colour }) => [key, colour]));
  const marks = words
    .flatMap(({ key, marked }) => marked.map(({ at }) => ({ key, at })))
    .toSorted((a, b) => a.at - b.at);
  const own = new Map<string, number[]>();
  for (const [index, { key }] of marks.entries()) {
    const same = own.get(key);
    if (same === undefined) own.set(key, [index]);
    else same.push(index);
  }
  const leastUsedBy = (key: string): number => {
    const used = Array.from({ length: WORD_COLOURS }, () => 0);
    for (const index of own.get(key) ?? []) {
      const at = marks[index]?.at ?? 0;
      for (const step of [-1, 1]) {
        for (let other = index + step; ; other += step) {
          const mark = marks[other];
          if (mark === undefined || Math.abs(mark.at - at) >= SIDE_BY_SIDE) break;
          const colour = mark.key === key ? undefined : colours.get(mark.key);
          if (colour === undefined) continue;
          used[colour] = (used[colour] ?? 0) + 1 / (Math.abs(mark.at - at) + 4);
        }
      }
    }
    return used.indexOf(Math.min(...used));
  };
  return words.map((word) => {
    const colour = colours.get(word.key) ?? leastUsedBy(word.key);
    colours.set(word.key, colour);
    return { ...word, colour };
  });
};

/**
 * The words of `note` that come back, and runs of them, those marked most
 * first. A word keeps the colour it has in `before`, what was found last.
 */
export const findRepeatedWords = (
  note: NoteText,
  { within, atLeast }: RepeatedWordsOptions,
  before: readonly RepeatedWord[] = [],
): readonly RepeatedWord[] => {
  const lines = readNote(note);
  const words = wordsOf(lines);
  /** By key: the browser may cut the same text into words in two ways. */
  const found = new Map<string, { at: number; end: number; line: number }[]>();
  for (const { key, length, starts } of runsToTell(words, atLeast)) {
    const places = found.get(key) ?? [];
    for (const start of starts) {
      const first = words.all[start];
      const last = words.all[start + length - 1];
      if (first !== undefined && last !== undefined) {
        places.push({ at: first.at, end: last.end, line: first.line });
      }
    }
    found.set(key, places);
  }
  const repeated: Omit<RepeatedWord, "colour">[] = [];
  for (const [key, all] of found) {
    const places: WordPlace[] = [];
    let end = 0;
    let word: string | undefined;
    for (const one of all.toSorted((a, b) => a.at - b.at)) {
      const line = lines[one.line];
      // One that starts within the last, as in 哈哈哈, is not another.
      if (line === undefined || one.at < end) continue;
      const [from, to] = [one.at - line.at, one.end - line.at];
      const place = placeIn(line, one.line, from, to);
      if (place === undefined) continue;
      places.push(place);
      word ??= line.read.text.slice(from, to);
      ({ end } = one);
    }
    const marked = within === "near" ? nearOnes(places) : places;
    if (word === undefined || places.length < atLeast || marked.length === 0) continue;
    repeated.push({ key, word, places, marked });
  }
  const firstAt = ({ places }: { readonly places: readonly WordPlace[] }) => places[0]?.at ?? 0;
  return withColours(
    repeated.toSorted((a, b) => b.marked.length - a.marked.length || firstAt(a) - firstAt(b)),
    before,
  );
};

/** The marks to draw: where a long and a short word are at one place, only the long one's. */
export const marksOf = (
  words: readonly RepeatedWord[],
): readonly { readonly word: RepeatedWord; readonly place: WordPlace }[] => {
  const lengthOf = ({ key }: RepeatedWord) => key.length;
  /** By line, as no mark goes past one. */
  const taken = new Map<number, WordPlace[]>();
  return words
    .toSorted((a, b) => lengthOf(b) - lengthOf(a))
    .flatMap((word) =>
      word.marked.flatMap((place) => {
        const onLine = taken.get(place.line) ?? [];
        if (onLine.some(({ from, to }) => from < place.to && place.from < to)) return [];
        onLine.push(place);
        taken.set(place.line, onLine);
        return [{ word, place }];
      }),
    );
};

/** The longest text selected that is looked for. */
const LONGEST_SELECTED = 20;

/** What is read of `selection`, if it is to be looked for: on one line, neither long nor with a space at an end. */
export const selectedForPlaces = (note: NoteText, selection: Selection): string | undefined => {
  const { start, end } = orderedRange(selection);
  if (start.line !== end.line) return undefined;
  const { text, parts } = readLine(note, start.line);
  /** How much is read before `column`. */
  const readBefore = (column: number): number => {
    const part = parts.findLast((one) => one.column <= column);
    return part === undefined ? 0 : part.at + Math.min(column - part.column, part.length);
  };
  const selected = text.slice(readBefore(start.column), readBefore(end.column));
  const isLookedFor =
    selected !== "" &&
    selected === selected.trim() &&
    !selected.includes("\n") &&
    Array.from(selected).length <= LONGEST_SELECTED;
  return isLookedFor ? selected : undefined;
};

/** `text` in small letters, unless that is of another length: places are counted in it. */
const inSmall = (text: string): string => {
  const small = text.toLowerCase();
  return small.length === text.length ? small : text;
};

/** Everywhere `looked` is in what is read of `note`, in order, inside longer words too. */
export const placesOfText = (note: NoteText, looked: string): readonly WordPlace[] => {
  if (looked === "") return [];
  const small = inSmall(looked);
  return readNote(note).flatMap((line, index) => {
    const text = inSmall(line.read.text);
    const places: WordPlace[] = [];
    for (let at = text.indexOf(small); at !== -1; at = text.indexOf(small, at + small.length)) {
      const place = placeIn(line, index, at, at + small.length);
      if (place !== undefined) places.push(place);
    }
    return places;
  });
};

/** Which of `places` is at `at`, or else nearest to it: where one is by now that was there. */
export const nearestPlace = (places: readonly WordPlace[], at: number): number => {
  let nearest = 0;
  for (const [index, place] of places.entries()) {
    const best = places[nearest]?.at ?? 0;
    if (Math.abs(place.at - at) < Math.abs(best - at)) nearest = index;
  }
  return nearest;
};
