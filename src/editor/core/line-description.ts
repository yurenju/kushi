/**
 * What a range of a line is, for drawing. `text` is plain content; later
 * kinds of Live Rendering add roles for marks (`#`, `**`, `` ` ``) and styled
 * content (bold, italic, inline code).
 */
export type SpanRole = "text";

/** A range `[from, to)` of a line's text, in UTF-16 code units. */
export type Span = { readonly from: number; readonly to: number; readonly role: SpanRole };

/**
 * How to draw one line. Depends only on the line's own text, so an edit to
 * one line never changes how another is drawn.
 *
 * - `blank`: empty or whitespace only; the break between two paragraphs.
 *   Drawn only `paragraph-gap` tall.
 * - `body`: ordinary text. Markdown that is not rendered yet (lists, links,
 *   `[[ ]]`) is body text.
 */
export type LineDescription = {
  readonly kind: "blank" | "body";
  /** Covers the whole line in order, with no gaps or overlaps. */
  readonly spans: readonly Span[];
};

const BLANK = /^[ \t]*$/;

export const describeLine = (text: string): LineDescription => ({
  kind: BLANK.test(text) ? "blank" : "body",
  spans: text === "" ? [] : [{ from: 0, to: text.length, role: "text" }],
});
