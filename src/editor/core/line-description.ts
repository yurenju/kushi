import type { EditorDocument } from "./document.ts";

/**
 * What a range of a line is, for drawing.
 *
 * - `text`: plain content.
 * - `heading-mark`: a heading's opening `#`s with the indent before and the
 *   spaces after them. Drawn as the hanging level marker, not inline.
 *
 * Later kinds of Live Rendering add roles for inline marks (`**`, `` ` ``)
 * and styled content (bold, italic, inline code).
 */
export type SpanRole = "text" | "heading-mark";

/** A range `[from, to)` of a line's text, in UTF-16 code units. */
export type Span = { readonly from: number; readonly to: number; readonly role: SpanRole };

export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;

/**
 * How to draw one line. Depends only on the line's own text, so an edit to
 * one line never changes how another is drawn.
 *
 * - `blank`: empty or whitespace only; the break between two paragraphs.
 *   Drawn only `paragraph-gap` tall.
 * - `heading`: an ATX heading (`#` to `######`, then a space or the end of
 *   the line), as CommonMark has it. Its first span is the `heading-mark`.
 * - `body`: ordinary text. Markdown that is not rendered yet (lists, links,
 *   `[[ ]]`) is body text.
 */
export type LineDescription =
  | { readonly kind: "blank" | "body"; readonly spans: readonly Span[] }
  | { readonly kind: "heading"; readonly level: HeadingLevel; readonly spans: readonly Span[] };

const BLANK = /^[ \t]*$/;

/** Up to three spaces of indent, one to six `#`, then spaces or tabs or the end of the line. */
const HEADING_OPENING = /^ {0,3}(#{1,6})(?:[ \t]+|$)/;

const LEVELS = [1, 2, 3, 4, 5, 6] as const;

/** Plain text spans for `[from, to)`, none when the range is empty. */
const textSpans = (from: number, to: number): Span[] =>
  from < to ? [{ from, to, role: "text" }] : [];

export const describeLine = (text: string): LineDescription => {
  if (BLANK.test(text)) return { kind: "blank", spans: textSpans(0, text.length) };
  const heading = HEADING_OPENING.exec(text);
  const level = LEVELS[(heading?.[1]?.length ?? 0) - 1];
  if (heading !== null && level !== undefined) {
    const markEnd = heading[0].length;
    return {
      kind: "heading",
      level,
      spans: [{ from: 0, to: markEnd, role: "heading-mark" }, ...textSpans(markEnd, text.length)],
    };
  }
  return { kind: "body", spans: textSpans(0, text.length) };
};

/** How to draw each line of a note, in order. */
export const describeDocument = (doc: EditorDocument): LineDescription[] =>
  doc.lines.map((line) => describeLine(line.text));
