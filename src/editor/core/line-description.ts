import { panic } from "../../lib/result/index.ts";
import { type InlineStyle, parseInline } from "./inline.ts";

export type { InlineStyle } from "./inline.ts";

/**
 * What a range of a line is, for drawing.
 *
 * - `text`: content.
 * - `heading-mark`: a heading's opening `#`s with the indent before and the
 *   spaces after them. Drawn as the hanging level marker, not inline.
 * - `mark`: an inline delimiter (`**`, `*`, `` ` ``) of a closed pair, or a
 *   heading's closing `#`s. Always drawn, faint, so the layout never changes
 *   as the caret moves.
 */
export type SpanRole = "text" | "heading-mark" | "mark";

/**
 * A range `[from, to)` of a line's text, in UTF-16 code units, with the
 * inline styles it is inside, outermost first. A pair's own marks carry its
 * style: the `**` of `**粗體**` are strong too.
 */
export type Span = {
  readonly from: number;
  readonly to: number;
  readonly role: SpanRole;
  readonly styles: readonly InlineStyle[];
};

export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;

/**
 * How to draw one line. Depends only on the line's own text, so an edit to
 * one line never changes how another is drawn.
 *
 * - `blank`: empty or whitespace only; the break between two paragraphs.
 *   Drawn only `paragraph-gap` tall.
 * - `heading`: an ATX heading (`#` to `######`, then a space or the end of
 *   the line), as CommonMark has it. Its first span is the `heading-mark`;
 *   an optional closing sequence of `#`s at the end is a `mark`.
 * - `body`: ordinary text. Markdown that is not rendered yet (lists, links,
 *   `[[ ]]`) is body text.
 *
 * Headings and body text carry inline styles: code spans, `*em*`, `**strong**`.
 */
export type LineDescription =
  | { readonly kind: "blank" | "body"; readonly spans: readonly Span[] }
  | { readonly kind: "heading"; readonly level: HeadingLevel; readonly spans: readonly Span[] };

const BLANK = /^[ \t]*$/;

/** Up to three spaces of indent, one to six `#`, then spaces or tabs or the end of the line. */
const HEADING_OPENING = /^ {0,3}#{1,6}(?:[ \t]+|$)/;

/**
 * A heading's optional closing sequence, matched against the text after its
 * opening: a run of `#` at the end of the line, before only spaces or tabs,
 * and either right after the opening (whose spaces separate it) or after a
 * space or tab.
 */
const HEADING_CLOSING = /(?:^|[ \t])(#+)[ \t]*$/;

const LEVELS = [1, 2, 3, 4, 5, 6] as const;

/**
 * Where a heading's opening mark (its indent, `#`s and the spaces after
 * them) ends, or undefined when `text` is not a heading.
 */
export const headingMarkEnd = (text: string): number | undefined =>
  HEADING_OPENING.exec(text)?.[0].length;

/**
 * The spans of `text[from, to)` with its inline styles, cut wherever a mark
 * or a styled range starts or ends. None when the range is empty.
 */
const inlineSpans = (text: string, from: number, to: number): Span[] => {
  const { ranges, marks } = parseInline(text, from, to);
  const cuts = new Set([from, to]);
  for (const range of [...ranges, ...marks]) cuts.add(range.from).add(range.to);
  const points = [...cuts].toSorted((a, b) => a - b);
  const outermostFirst = ranges.toSorted((a, b) => a.from - b.from || b.to - a.to);
  const spans: Span[] = [];
  for (const [index, start] of points.slice(0, -1).entries()) {
    const end = points[index + 1] ?? to;
    const inside = (range: { from: number; to: number }) => range.from <= start && end <= range.to;
    const styles = new Set(outermostFirst.filter(inside).map((range) => range.style));
    spans.push({
      from: start,
      to: end,
      role: marks.some(inside) ? "mark" : "text",
      styles: [...styles],
    });
  }
  return spans;
};

export const describeLine = (text: string): LineDescription => {
  if (BLANK.test(text)) {
    const spans: Span[] =
      text === "" ? [] : [{ from: 0, to: text.length, role: "text", styles: [] }];
    return { kind: "blank", spans };
  }
  const markEnd = headingMarkEnd(text);
  if (markEnd !== undefined) {
    // The opening mark without its indent and spaces is just its one to six #s.
    const hashes = text.slice(0, markEnd).trim().length;
    const level = LEVELS[hashes - 1] ?? panic(`a heading opens with ${hashes} #s`);
    const closing = HEADING_CLOSING.exec(text.slice(markEnd));
    const closingFrom =
      closing === null ? text.length : markEnd + closing.index + closing[0].indexOf("#");
    const closingTo = closingFrom + (closing?.[1]?.length ?? 0);
    const closingSpans: Span[] = [];
    if (closingTo > closingFrom) {
      closingSpans.push({ from: closingFrom, to: closingTo, role: "mark", styles: [] });
    }
    if (text.length > closingTo) {
      closingSpans.push({ from: closingTo, to: text.length, role: "text", styles: [] });
    }
    return {
      kind: "heading",
      level,
      spans: [
        { from: 0, to: markEnd, role: "heading-mark", styles: [] },
        ...inlineSpans(text, markEnd, closingFrom),
        ...closingSpans,
      ],
    };
  }
  return { kind: "body", spans: inlineSpans(text, 0, text.length) };
};
