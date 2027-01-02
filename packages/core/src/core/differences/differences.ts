// What changed between two texts of a note, as the change history (修改紀錄)
// shows it: in the Markdown source, line by line (a paragraph is a line), and
// in a line that changed a little, word by word.
import { alike, type Budget, heaviest, spend } from "./align.ts";

/** Part of a line that changed: in both texts, only in the earlier one, or only in the later. */
export type Piece = {
  readonly kind: "same" | "deleted" | "added";
  readonly text: string;
};

/**
 * What to show one after another. `apart` says that there is a blank line
 * above, where a line changed.
 */
export type Block =
  /** Lines in both, blank ones among them. */
  | { readonly kind: "same"; readonly lines: readonly string[] }
  /** One line that changed in part. */
  | { readonly kind: "changed"; readonly pieces: readonly Piece[]; readonly apart: boolean }
  /** One line only in the later text, or only in the earlier. */
  | { readonly kind: "added" | "deleted"; readonly text: string; readonly apart: boolean }
  /** Where nothing else changed: blank lines that came, or went. */
  | { readonly kind: "blank"; readonly change: "added" | "deleted"; readonly count: number };

export type Difference = {
  readonly blocks: readonly Block[];
  /** How many characters came, and went, white space not counted. */
  readonly added: number;
  readonly deleted: number;
};

/** Whether there is any difference in it, if only in white space. */
export const differs = ({ blocks }: Difference): boolean =>
  blocks.some(({ kind }) => kind !== "same");

/** A text as its lines that are not blank, each with how many blank ones are above it. */
type Lines = {
  readonly texts: readonly string[];
  readonly blanks: readonly number[];
  /** How many blank lines there are at the end. */
  readonly blanksAtEnd: number;
};

const linesOf = (text: string): Lines => {
  const texts: string[] = [];
  const blanks: number[] = [];
  let count = 0;
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === "") count += 1;
    else {
      texts.push(line);
      blanks.push(count);
      count = 0;
    }
  }
  return { texts, blanks, blanksAtEnd: count };
};

/** How many characters `text` has, white space not counted, nor what only changes the one before it. */
const charactersIn = (text: string): number => text.match(/[^\s\p{M}\u200D]/gu)?.length ?? 0;

/** Every two letters next to each other in a line, and how often. */
type Letters = { readonly length: number; readonly twos: ReadonlyMap<number, number> };

const lettersOf = (line: string): Letters => {
  const twos = new Map<number, number>();
  for (let at = 0; at + 1 < line.length; at += 1) {
    const two = line.charCodeAt(at) * 0x10000 + line.charCodeAt(at + 1);
    twos.set(two, (twos.get(two) ?? 0) + 1);
  }
  return { length: Math.max(line.length - 1, 0), twos };
};

/** Lines less alike than this show as one deleted and one added: their words would only be crumbs. */
const ALIKE_ENOUGH = 0.4;

/** How alike two lines are, from 0 to 1, by the letters next to each other; 0 when not enough to compare. */
const likeness = (one: Letters, other: Letters): number => {
  const total = one.length + other.length;
  if (total === 0 || (2 * Math.min(one.length, other.length)) / total <= ALIKE_ENOUGH) return 0;
  const [fewer, more] = one.twos.size < other.twos.size ? [one, other] : [other, one];
  let shared = 0;
  for (const [two, count] of fewer.twos) shared += Math.min(count, more.twos.get(two) ?? 0);
  const like = (2 * shared) / total;
  return like > ALIKE_ENOUGH ? like : 0;
};

/** Which of the lines `before` became which of `now`, by their places; none where that takes too long to tell. */
const becameOf = (before: readonly string[], now: readonly string[], budget: Budget) => {
  const letters = [...before, ...now].reduce((sum, { length }) => sum + length, 0);
  // Each line is compared with every other, at worst letter by letter.
  const steps = letters + (before.length * now.length * letters) / (before.length + now.length);
  if (before.length === 0 || now.length === 0 || !spend(budget, steps)) return [];
  const [earlier, later] = [before.map(lettersOf), now.map(lettersOf)];
  return heaviest(before.length, now.length, (row, column) => {
    const [one, other] = [earlier[row], later[column]];
    return one === undefined || other === undefined ? 0 : likeness(one, other);
  });
};

const words = new Intl.Segmenter(undefined, { granularity: "word" });

/** How many steps of the budget it takes to tell the words in a letter. */
const STEPS_A_LETTER = 20;

/** Too little to stand alone between two changes: a letter, a space. Punctuation is not, as it sets them apart. */
const isCrumb = (text: string): boolean => text.length < 2 && !/\p{P}/u.test(text);

/** Where a pair of surrogates would be split, one less: the start of it. */
const wholeAt = (text: string, at: number): number =>
  /[\uD800-\uDBFF]/.test(text.charAt(at - 1)) ? at - 1 : at;

const withoutEmpty = (pieces: readonly Piece[]): Piece[] =>
  pieces.filter(({ text }) => text !== "");

/** The same as `piecesOf`, of lines too long for it: one change, from the first letter that differs to the last. */
const roughPiecesOf = (before: string, now: string): Piece[] => {
  const shorter = Math.min(before.length, now.length);
  let start = 0;
  while (start < shorter && before[start] === now[start]) start += 1;
  start = wholeAt(before, start);
  let end = 0;
  while (end < shorter - start && before.at(-1 - end) === now.at(-1 - end)) end += 1;
  // Its second half alone is no character.
  if (/[\uDC00-\uDFFF]/.test(before.charAt(before.length - end))) end -= 1;
  return withoutEmpty([
    { kind: "same", text: before.slice(0, start) },
    { kind: "deleted", text: before.slice(start, before.length - end) },
    { kind: "added", text: now.slice(start, now.length - end) },
    { kind: "same", text: before.slice(before.length - end) },
  ]);
};

/** What changed from `before` to `now`, two lines, by whole words; Chinese and Japanese ones as a dictionary has them. */
const piecesOf = (before: string, now: string, budget: Budget): Piece[] => {
  if (!spend(budget, (before.length + now.length) * STEPS_A_LETTER)) {
    return roughPiecesOf(before, now);
  }
  const [earlier, later] = [before, now].map((line) =>
    Array.from(words.segment(line), ({ segment }) => segment),
  );
  if (earlier === undefined || later === undefined) return [];

  /** The line as changes, each with what is the same after it. */
  const changes: { deleted: string; added: string; same: string }[] = [
    { deleted: "", added: "", same: "" },
  ];
  let [one, other] = [0, 0];
  for (const [first, second] of [
    ...alike(earlier, later, budget),
    [earlier.length, later.length],
  ]) {
    const deleted = earlier.slice(one, first).join("");
    const added = later.slice(other, second).join("");
    const last = changes.at(-1);
    // The same words, told apart another way because of those around them.
    const same = `${deleted === added ? deleted : ""}${earlier[first ?? 0] ?? ""}`;
    if (deleted !== added) changes.push({ deleted, added, same });
    else if (last !== undefined) last.same += same;
    [one, other] = [(first ?? 0) + 1, (second ?? 0) + 1];
  }
  const joined: typeof changes = [];
  for (const [at, change] of changes.entries()) {
    const last = joined.at(-1);
    // Not the start of the line, which no change comes before.
    if (last !== undefined && at > 1 && isCrumb(last.same)) {
      last.deleted += last.same + change.deleted;
      last.added += last.same + change.added;
      last.same = change.same;
    } else joined.push(change);
  }
  return withoutEmpty(
    joined.flatMap(({ deleted, added, same }): Piece[] => [
      { kind: "deleted", text: deleted },
      { kind: "added", text: added },
      { kind: "same", text: same },
    ]),
  );
};

/** About a tenth of a second's work. */
const STEPS = 10_000_000;

/** What changed from the text `before` to `now`. Of very long texts it marks more than changed, but never less. */
export const differenceOf = (before: string, now: string): Difference => {
  const [earlier, later] = [linesOf(before), linesOf(now)];
  const budget: Budget = { steps: STEPS };
  const blocks: Block[] = [];
  let [added, deleted] = [0, 0];

  /** The lines of the last block, where it is one both texts have. */
  let run: string[] | undefined;
  const same = (lines: readonly string[]) => {
    if (lines.length === 0) return;
    if (run === undefined) {
      run = [];
      blocks.push({ kind: "same", lines: run });
    }
    for (const line of lines) run.push(line);
  };
  const push = (block: Block) => {
    run = undefined;
    blocks.push(block);
  };
  const addedLine = (at: number) => {
    const text = later.texts[at] ?? "";
    added += charactersIn(text);
    push({ kind: "added", text, apart: (later.blanks[at] ?? 0) > 0 });
  };
  const deletedLine = (at: number) => {
    const text = earlier.texts[at] ?? "";
    deleted += charactersIn(text);
    push({ kind: "deleted", text, apart: (earlier.blanks[at] ?? 0) > 0 });
  };
  const changedLine = (one: number, other: number) => {
    const pieces = piecesOf(earlier.texts[one] ?? "", later.texts[other] ?? "", budget);
    for (const { kind, text } of pieces) {
      if (kind === "added") added += charactersIn(text);
      if (kind === "deleted") deleted += charactersIn(text);
    }
    push({ kind: "changed", pieces, apart: (later.blanks[other] ?? 0) > 0 });
  };

  /** The lines from `one` to `oneEnd` of the earlier text, now those from `other` to `otherEnd` of the later. */
  const hunk = (one: number, oneEnd: number, other: number, otherEnd: number) => {
    const became = becameOf(
      earlier.texts.slice(one, oneEnd),
      later.texts.slice(other, otherEnd),
      budget,
    );
    let [first, second] = [one, other];
    for (const [row, column] of [...became, [oneEnd - one, otherEnd - other] as const]) {
      for (; first < one + row; first += 1) deletedLine(first);
      for (; second < other + column; second += 1) addedLine(second);
      if (first < oneEnd && second < otherEnd) changedLine(first, second);
      first += 1;
      second += 1;
    }
  };

  /** The blank lines both have, or how many more one of them has. */
  const blanks = (was: number, is: number) => {
    if (was !== is) {
      push({
        kind: "blank",
        change: is > was ? "added" : "deleted",
        count: Math.abs(is - was),
      });
    }
    same(Array.from({ length: Math.min(was, is) }, () => ""));
  };

  let [one, other] = [0, 0];
  for (const [first, second] of alike(earlier.texts, later.texts, budget)) {
    const isMoved = first > one || second > other;
    hunk(one, first, other, second);
    const [was, is] = [earlier.blanks[first] ?? 0, later.blanks[second] ?? 0];
    // Beside a line that came or went, its blank lines did too: that is no news.
    blanks(isMoved ? is : was, is);
    same([later.texts[second] ?? ""]);
    [one, other] = [first + 1, second + 1];
  }
  if (one < earlier.texts.length || other < later.texts.length) {
    hunk(one, earlier.texts.length, other, later.texts.length);
  } else if (earlier.texts.length > 0 || earlier.blanksAtEnd !== later.blanksAtEnd) {
    blanks(earlier.blanksAtEnd, later.blanksAtEnd);
  }
  return { blocks, added, deleted };
};
