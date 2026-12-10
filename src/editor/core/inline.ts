/**
 * Inline Markdown on one line: code spans (`` ` ``), emphasis (`*`, `**`),
 * highlight (`==`) and strikethrough (`~~`), found with CommonMark's rules
 * (with the CJK-friendly emphasis amendment) but never across lines.
 * Characters that do not form a closed pair stay plain text.
 */

/** How a range of a line is styled. */
export type InlineStyle = "strong" | "em" | "code" | "highlight" | "strike";

/** A range `[from, to)` of a line's text, in UTF-16 code units. */
export type TextRange = { readonly from: number; readonly to: number };

/** A styled range, its delimiters included. */
export type StyledRange = TextRange & { readonly style: InlineStyle };

/** What inline parsing found: the styled ranges and which characters are their delimiters. */
export type Inline = {
  readonly ranges: readonly StyledRange[];
  readonly marks: readonly TextRange[];
};

/** The characters whose runs open and close emphasis-like pairs. */
type DelimiterChar = "*" | "=" | "~";

/**
 * Styles of the pairs `=` and `~` form. Unlike `*`, they pair only as runs
 * of exactly two (`==`, `~~`); a run of another length is plain text.
 */
const PAIRED_STYLES: Readonly<Record<Exclude<DelimiterChar, "*">, InlineStyle>> = {
  "=": "highlight",
  "~": "strike",
};

/** A run of `*`, `==` or `~~` that may open or close a pair. */
type Delimiter = {
  readonly char: DelimiterChar;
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

/**
 * CJK characters as the CJK-friendly amendment defines them: East Asian Width
 * W, F or H and not a default-emoji-presentation character, or Hangul script.
 * The ranges are the amendment's own table for Unicode 18 (its `ranges.md`),
 * as inclusive code point ranges, since JavaScript regular expressions have
 * no East Asian Width property.
 */
const CJK_RANGES: readonly (readonly [number, number])[] = [
  [0x1100, 0x11ff],
  [0x20a9, 0x20a9],
  [0x2329, 0x232a],
  [0x2630, 0x2637],
  [0x268a, 0x268f],
  [0x2e80, 0x2e99],
  [0x2e9b, 0x2ef3],
  [0x2f00, 0x2fd5],
  [0x2ff0, 0x303e],
  [0x3041, 0x3096],
  [0x3099, 0x30ff],
  [0x3105, 0x312f],
  [0x3131, 0x318e],
  [0x3190, 0x31e5],
  [0x31ef, 0x321e],
  [0x3220, 0x3247],
  [0x3250, 0xa48c],
  [0xa490, 0xa4c6],
  [0xa960, 0xa97c],
  [0xac00, 0xd7a3],
  [0xd7b0, 0xd7c6],
  [0xd7cb, 0xd7fb],
  [0xf900, 0xfaff],
  [0xfe10, 0xfe19],
  [0xfe30, 0xfe52],
  [0xfe54, 0xfe66],
  [0xfe68, 0xfe6b],
  [0xff01, 0xffbe],
  [0xffc2, 0xffc7],
  [0xffca, 0xffcf],
  [0xffd2, 0xffd7],
  [0xffda, 0xffdc],
  [0xffe0, 0xffe6],
  [0xffe8, 0xffee],
  [0x16fe0, 0x16fe4],
  [0x16ff0, 0x16ff6],
  [0x17000, 0x18cda],
  [0x18cff, 0x18d20],
  [0x18d80, 0x18df2],
  [0x18e00, 0x19191],
  [0x191a0, 0x191d2],
  [0x1aff0, 0x1aff3],
  [0x1aff5, 0x1affb],
  [0x1affd, 0x1affe],
  [0x1b000, 0x1b128],
  [0x1b132, 0x1b132],
  [0x1b150, 0x1b152],
  [0x1b155, 0x1b155],
  [0x1b164, 0x1b168],
  [0x1b170, 0x1b2fb],
  [0x1d300, 0x1d356],
  [0x1d360, 0x1d376],
  [0x1f1ae, 0x1f1ae],
  [0x1f200, 0x1f200],
  [0x1f202, 0x1f202],
  [0x1f210, 0x1f219],
  [0x1f21b, 0x1f22e],
  [0x1f230, 0x1f231],
  [0x1f237, 0x1f237],
  [0x1f23b, 0x1f23b],
  [0x1f240, 0x1f248],
  [0x1f260, 0x1f265],
  [0x1f7da, 0x1f7da],
  [0x20000, 0x3fffd],
];
/** Variation selectors that may follow a CJK or punctuation character (U+FE0F is the emoji one). */
const NON_EMOJI_VARIATION_SELECTOR = /[︀-︎]/;
/** Selectors in the Variation Selectors Supplement block, used after ideographs. */
const IDEOGRAPHIC_VARIATION_SELECTOR = /[\u{E0100}-\u{E01EF}]/u;

/** The start and end of the line count as whitespace. */
const isWhitespace = (char: string) => char === "" || WHITESPACE.test(char);
const isPunctuation = (char: string) => PUNCTUATION.test(char);
const isCjk = (char: string): boolean => {
  const code = char.codePointAt(0);
  return code !== undefined && CJK_RANGES.some(([low, high]) => low <= code && code <= high);
};

/**
 * A run of `char`s from `from` to `to`, with CommonMark's flanking rules as
 * amended by the CJK-friendly emphasis spec
 * (https://github.com/tats-u/markdown-cjk-friendly): punctuation next to a
 * delimiter stops it flanking only when neither neighbour is a CJK character,
 * so `：*斜體。*角色` and `**「粗體」**中文` work. A variation selector after
 * the preceding character is skipped to find its base character.
 *
 * One deliberate difference from both: a run between two ASCII letters or
 * digits, as in `2*3*4`, neither opens nor closes, so arithmetic stays plain
 * text. The amendment never changes the ASCII-only case, so the two rules
 * do not interact.
 */
const classifyDelimiterRun = (
  text: string,
  char: DelimiterChar,
  from: number,
  to: number,
): Delimiter => {
  const before = charBefore(text, from);
  const base = NON_EMOJI_VARIATION_SELECTOR.test(before)
    ? charBefore(text, from - before.length)
    : before;
  const after = charAt(text, to);
  const nextToCjk = isCjk(base) || isCjk(after);
  // The amendment's definitions, simplified as in its implementers' tips.
  const leftFlanking =
    !isWhitespace(after) &&
    (!isPunctuation(after) ||
      isWhitespace(before) ||
      isPunctuation(base) ||
      nextToCjk ||
      IDEOGRAPHIC_VARIATION_SELECTOR.test(before));
  const rightFlanking =
    !isWhitespace(before) &&
    (!isPunctuation(base) || isWhitespace(after) || isPunctuation(after) || nextToCjk);
  const insideWord = ASCII_ALPHANUMERIC.test(before) && ASCII_ALPHANUMERIC.test(after);
  return {
    char,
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
 * usable opener of the same character before it, `**` before `*`, and the
 * rule of three. `==` and `~~` follow the same steps; each run of them is
 * exactly two long, so the rule of three never applies to them.
 */
const matchEmphasis = (
  delimiters: Delimiter[],
  ranges: StyledRange[],
  marks: TextRange[],
): void => {
  const openersBottom = new Map<string, number>();
  for (let closerIndex = 0; closerIndex < delimiters.length;) {
    const closer = delimiters[closerIndex];
    if (closer === undefined) break;
    if (closer.removed || !closer.canClose || closer.length === 0) {
      closerIndex += 1;
      continue;
    }
    const key = `${closer.char}${closer.originalLength % 3}${closer.canOpen}`;
    const bottom = openersBottom.get(key) ?? -1;
    let openerIndex = closerIndex - 1;
    for (; openerIndex > bottom; openerIndex -= 1) {
      const opener = delimiters[openerIndex];
      if (
        opener === undefined ||
        opener.char !== closer.char ||
        opener.removed ||
        !opener.canOpen ||
        opener.length === 0
      ) {
        continue;
      }
      if (closer.char !== "*") break;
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
    const style = closer.char === "*" ? (used === 2 ? "strong" : "em") : PAIRED_STYLES[closer.char];
    ranges.push({ from: openEnd - used, to: closer.from + used, style });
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
  const marks: TextRange[] = [];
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
      delimiters.push(classifyDelimiterRun(line, "*", index, end));
      index = end;
    } else if (char === "=" || char === "~") {
      const end = runEnd(line, index, char);
      if (end - index === 2) delimiters.push(classifyDelimiterRun(line, char, index, end));
      index = end;
    } else {
      index += 1;
    }
  }
  matchEmphasis(delimiters, ranges, marks);
  return { ranges, marks };
};
