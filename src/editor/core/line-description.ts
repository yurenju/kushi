import { panic } from "../../lib/result/index.ts";
import {
  type InlineStyle,
  type Link,
  parseInline,
  type StyledRange,
  type TextRange,
} from "./inline.ts";

export type { InlineStyle, Link, TextRange } from "./inline.ts";

/**
 * What a range of a line is, for drawing.
 *
 * - `text`: content.
 * - `heading-mark`: a heading's opening `#`s with the indent before and the
 *   spaces after them. Drawn as the hanging level marker, not inline.
 * - `mark`: an inline delimiter (`**`, `*`, `==`, `~~`, `` ` ``) of a closed
 *   pair, a heading's closing `#`s, a divider's `---`, or a table row's `|`
 *   and a table's delimiter row. Always drawn, faint,
 *   so the layout never changes as the caret moves.
 * - `link-mark`: a link's source around its text (`[`, `](url "title")`).
 *   Hidden while the link is collapsed, drawn faint while it is expanded.
 */
export type SpanRole = "text" | "heading-mark" | "mark" | "link-mark";

/**
 * A range of a line's text with its role and the inline styles it is inside,
 * outermost first. A pair's own marks carry its style: the `**` of
 * `**粗體**` are strong too. A span in a link carries it (and the `link`
 * style); every span of one link carries the same link.
 */
export type Span = TextRange & {
  readonly role: SpanRole;
  readonly styles: readonly InlineStyle[];
  readonly link?: Link;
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
 * - `divider`: a thematic break, as CommonMark has it (three or more `-`,
 *   `*` or `_`, alone on the line). Its one span is a `mark`. `---` under a
 *   paragraph is a divider too: Setext headings are not supported (ADR 0005).
 * - `body`: ordinary text. Tables are body text too, not drawn as tables:
 *   only their `|` and delimiter row are faint marks. Markdown that is not rendered yet (lists,
 *   `[[ ]]`) is body text.
 *
 * Headings and body text carry inline styles: code spans, `*em*`,
 * `**strong**`, `==highlight==`, `~~strike~~`, and links.
 */
export type LineDescription =
  | { readonly kind: "blank" | "divider" | "body"; readonly spans: readonly Span[] }
  | { readonly kind: "heading"; readonly level: HeadingLevel; readonly spans: readonly Span[] };

const BLANK = /^[ \t]*$/;

/** Up to three spaces of indent, then three or more of one of `-`, `*`, `_`, spaces and tabs between. */
const DIVIDER = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;

/** Up to three spaces of indent, one to six `#`, then spaces or tabs or the end of the line. */
const HEADING_OPENING = /^ {0,3}#{1,6}(?:[ \t]+|$)/;

/**
 * A heading's optional closing sequence, matched against the text after its
 * opening: a run of `#` at the end of the line, before only spaces or tabs,
 * and either right after the opening (whose spaces separate it) or after a
 * space or tab.
 */
const HEADING_CLOSING = /(?:^|[ \t])(#+)[ \t]*$/;

/**
 * A table row, told from its own line alone: it starts with `|` after up to
 * three spaces of indent. Rows written without a leading `|` stay plain.
 */
const TABLE_ROW = /^ {0,3}\|/;

/** A table's delimiter row, such as `|---|:--:|`; it must hold at least one `|`. */
const TABLE_DELIMITER_ROW = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;

const LEVELS = [1, 2, 3, 4, 5, 6] as const;

/**
 * Where a heading's opening mark (its indent, `#`s and the spaces after
 * them) ends, or undefined when `text` is not a heading.
 */
export const headingMarkEnd = (text: string): number | undefined =>
  HEADING_OPENING.exec(text)?.[0].length;

/**
 * The `|`s of a table row that separate its cells: not escaped and not inside
 * a code span. None when `text` is not a table row.
 */
const tableBars = (text: string, ranges: readonly StyledRange[]): TextRange[] => {
  if (!TABLE_ROW.test(text)) return [];
  const inCode = (index: number) =>
    ranges.some((range) => range.style === "code" && range.from < index && index < range.to);
  const bars: TextRange[] = [];
  for (let index = text.indexOf("|"); index !== -1; index = text.indexOf("|", index + 1)) {
    if (text[index - 1] !== "\\" && !inCode(index)) bars.push({ from: index, to: index + 1 });
  }
  return bars;
};

/**
 * The spans of `text[from, to)` with its inline styles, cut wherever a mark
 * or a styled range starts or ends. None when the range is empty.
 */
const inlineSpans = (text: string, from: number, to: number): Span[] => {
  const parsed = parseInline(text, from, to);
  const { ranges, links } = parsed;
  // A | in a link's source (its destination or title) is part of the link, not a table mark.
  const inLinkSource = (bar: TextRange) =>
    links.some(
      (link) =>
        link.from <= bar.from &&
        bar.to <= link.to &&
        !(link.text.from <= bar.from && bar.to <= link.text.to),
    );
  const marks = [...parsed.marks, ...tableBars(text, ranges).filter((bar) => !inLinkSource(bar))];
  const cuts = new Set([from, to]);
  for (const range of [...ranges, ...marks]) cuts.add(range.from).add(range.to);
  for (const link of links) cuts.add(link.text.from).add(link.text.to);
  const points = [...cuts].toSorted((a, b) => a - b);
  const outermostFirst = ranges.toSorted((a, b) => a.from - b.from || b.to - a.to);
  const spans: Span[] = [];
  for (const [index, start] of points.slice(0, -1).entries()) {
    const end = points[index + 1] ?? to;
    const inside = (range: TextRange) => range.from <= start && end <= range.to;
    const styles = new Set(outermostFirst.filter(inside).map((range) => range.style));
    const link = links.find(inside);
    const role = marks.some(inside)
      ? "mark"
      : link !== undefined && !inside(link.text)
        ? "link-mark"
        : "text";
    const span: Span = { from: start, to: end, role, styles: [...styles] };
    spans.push(link === undefined ? span : { ...span, link });
  }
  return spans;
};

export const describeLine = (text: string): LineDescription => {
  if (BLANK.test(text)) {
    const spans: Span[] =
      text === "" ? [] : [{ from: 0, to: text.length, role: "text", styles: [] }];
    return { kind: "blank", spans };
  }
  if (DIVIDER.test(text)) {
    return { kind: "divider", spans: [{ from: 0, to: text.length, role: "mark", styles: [] }] };
  }
  if (text.includes("|") && TABLE_DELIMITER_ROW.test(text)) {
    return { kind: "body", spans: [{ from: 0, to: text.length, role: "mark", styles: [] }] };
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
