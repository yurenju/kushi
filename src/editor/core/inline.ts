/**
 * Inline Markdown on one line: code spans (`` ` ``) and emphasis (`*`, `**`),
 * found with CommonMark's rules but never across lines. Characters that do
 * not form a closed pair stay plain text.
 */

/** How a range of a line is styled. */
export type InlineStyle = "strong" | "em" | "code";

/** A styled range `[from, to)`, its delimiters included. */
export type StyledRange = {
  readonly from: number;
  readonly to: number;
  readonly style: InlineStyle;
};

/** What inline parsing found: the styled ranges and which characters are their delimiters. */
export type Inline = {
  readonly ranges: readonly StyledRange[];
  readonly marks: readonly { readonly from: number; readonly to: number }[];
};

/** A run of `*` that may open or close emphasis. */
type Delimiter = {
  /** Where its unused `*`s start; closing uses them from the left. */
  from: number;
  /** How many of its `*`s are unused; opening uses them from the right. */
  length: number;
  readonly originalLength: number;
  readonly canOpen: boolean;
  readonly canClose: boolean;
  removed: boolean;
};

const ASCII_PUNCTUATION = /[!-/:-@[-`{-~]/;
const WHITESPACE = /\s/u;
const PUNCTUATION = /[\p{P}\p{S}]/u;
const ASCII_ALPHANUMERIC = /[0-9A-Za-z]/;

/** The code point that ends right before `index`, or "" at the start of the line. */
const charBefore = (text: string, index: number): string => {
  if (index <= 0) return "";
  const low = text.charCodeAt(index - 1);
  const start = low >= 0xdc00 && low <= 0xdfff && index >= 2 ? index - 2 : index - 1;
  return String.fromCodePoint(text.codePointAt(start) ?? 0);
};

/** The code point that starts at `index`, or "" at the end of the line. */
const charAt = (text: string, index: number): string =>
  index >= text.length ? "" : String.fromCodePoint(text.codePointAt(index) ?? 0);

/** The start and end of the line count as whitespace. */
const isWhitespace = (char: string) => char === "" || WHITESPACE.test(char);
const isPunctuation = (char: string) => PUNCTUATION.test(char);

/**
 * A run of `*`s from `from` to `to`, with CommonMark's flanking rules. One
 * deliberate difference: a run between two ASCII letters or digits, as in
 * `2*3*4`, neither opens nor closes, so arithmetic stays plain text.
 * Between CJK characters (`中文*強調*中文`) emphasis still works.
 */
const delimiter = (text: string, from: number, to: number): Delimiter => {
  const before = charBefore(text, from);
  const after = charAt(text, to);
  const leftFlanking =
    !isWhitespace(after) &&
    (!isPunctuation(after) || isWhitespace(before) || isPunctuation(before));
  const rightFlanking =
    !isWhitespace(before) &&
    (!isPunctuation(before) || isWhitespace(after) || isPunctuation(after));
  const insideWord = ASCII_ALPHANUMERIC.test(before) && ASCII_ALPHANUMERIC.test(after);
  return {
    from,
    length: to - from,
    originalLength: to - from,
    canOpen: leftFlanking && !insideWord,
    canClose: rightFlanking && !insideWord,
    removed: false,
  };
};

/** Where the run of `char` starting at `from` ends. */
const runEnd = (text: string, from: number, char: string): number => {
  let end = from;
  while (text[end] === char) end += 1;
  return end;
};

/** The end of the closing backtick run of exactly `length`, searching from `from`. */
const codeSpanEnd = (text: string, from: number, length: number): number | undefined => {
  for (let index = text.indexOf("`", from); index !== -1; index = text.indexOf("`", index)) {
    const end = runEnd(text, index, "`");
    if (end - index === length) return end;
    index = end;
  }
  return undefined;
};

/**
 * CommonMark's "process emphasis": match each closer with the nearest
 * usable opener before it, `**` before `*`, and the rule of three.
 */
const matchEmphasis = (
  delimiters: Delimiter[],
  ranges: StyledRange[],
  marks: { from: number; to: number }[],
): void => {
  const openersBottom = new Map<string, number>();
  for (let closerIndex = 0; closerIndex < delimiters.length;) {
    const closer = delimiters[closerIndex];
    if (closer === undefined) break;
    if (closer.removed || !closer.canClose || closer.length === 0) {
      closerIndex += 1;
      continue;
    }
    const key = `${closer.originalLength % 3}${closer.canOpen}`;
    const bottom = openersBottom.get(key) ?? -1;
    let openerIndex = closerIndex - 1;
    for (; openerIndex > bottom; openerIndex -= 1) {
      const opener = delimiters[openerIndex];
      if (opener === undefined || opener.removed || !opener.canOpen || opener.length === 0) {
        continue;
      }
      const sum = opener.originalLength + closer.originalLength;
      const ruleOfThree =
        (opener.canClose || closer.canOpen) &&
        sum % 3 === 0 &&
        !(opener.originalLength % 3 === 0 && closer.originalLength % 3 === 0);
      if (!ruleOfThree) break;
    }
    const opener = openerIndex > bottom ? delimiters[openerIndex] : undefined;
    if (opener === undefined) {
      openersBottom.set(key, closerIndex - 1);
      if (!closer.canOpen) closer.removed = true;
      closerIndex += 1;
      continue;
    }
    const used = opener.length >= 2 && closer.length >= 2 ? 2 : 1;
    const openEnd = opener.from + opener.length;
    marks.push(
      { from: openEnd - used, to: openEnd },
      { from: closer.from, to: closer.from + used },
    );
    ranges.push({
      from: openEnd - used,
      to: closer.from + used,
      style: used === 2 ? "strong" : "em",
    });
    for (let between = openerIndex + 1; between < closerIndex; between += 1) {
      const skipped = delimiters[between];
      if (skipped !== undefined) skipped.removed = true;
    }
    opener.length -= used;
    closer.from += used;
    closer.length -= used;
    if (closer.length === 0) closerIndex += 1;
  }
};

/** Finds the code spans and emphasis in `text[from, to)`. */
export const parseInline = (text: string, from: number, to: number): Inline => {
  const ranges: StyledRange[] = [];
  const marks: { from: number; to: number }[] = [];
  const delimiters: Delimiter[] = [];
  const line = text.slice(0, to);
  let index = from;
  while (index < to) {
    const char = line[index];
    if (char === "\\" && ASCII_PUNCTUATION.test(line[index + 1] ?? "")) {
      index += 2;
    } else if (char === "`") {
      const openEnd = runEnd(line, index, "`");
      const closeEnd = codeSpanEnd(line, openEnd, openEnd - index);
      if (closeEnd === undefined) {
        index = openEnd;
      } else {
        const length = openEnd - index;
        ranges.push({ from: index, to: closeEnd, style: "code" });
        marks.push({ from: index, to: openEnd }, { from: closeEnd - length, to: closeEnd });
        index = closeEnd;
      }
    } else if (char === "*") {
      const end = runEnd(line, index, "*");
      delimiters.push(delimiter(line, index, end));
      index = end;
    } else {
      index += 1;
    }
  }
  matchEmphasis(delimiters, ranges, marks);
  return { ranges, marks };
};
