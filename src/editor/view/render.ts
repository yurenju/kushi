import { panic, unreachable } from "../../lib/result/index.ts";
import {
  describeLine,
  headingMarkEnd,
  type NoteText,
  type InlineStyle,
  isCollapsed,
  type LineChange,
  lineText,
  listIndentUnit,
  orderedRange,
  type Selection,
  selectionTouches,
  type Span,
} from "../core/index.ts";
import { HANGING_ATTRIBUTE } from "./dom-position.ts";

export const LINE_CLASS = "kushi-line";

/** Holds a heading's raw `#`s, drawn hanging left of the margin (see editor.css). */
export const HEADING_MARK_CLASS = "kushi-heading-mark";

/**
 * Set on a heading's line element while the caret is at its start: the raw
 * `#`s show instead of the level marker.
 */
const SOURCE_ATTRIBUTE = "data-show-source";

/**
 * Holds a list marker and the indent before it, drawn faint and hanging
 * outside the text, `marker-gap` left of it (see editor.css).
 */
const LINE_MARK_CLASS = "kushi-line-mark";

/** Holds the whitespace right before a line's text, hanging just left of it, unseen. */
const HANGING_SPACE_CLASS = "kushi-hanging-space";

/** Holds an inline delimiter (`**`, `*`, `==`, `~~`, `` ` ``), always drawn faint. */
const MARK_CLASS = "kushi-mark";

/**
 * Styles drawn on one element around all of a styled range, delimiters
 * included, so it gets one background: a code span or a highlight.
 */
type BoxStyle = Extract<InlineStyle, "code" | "highlight">;

const BOX_CLASSES: Readonly<Record<BoxStyle, string>> = {
  code: "kushi-code",
  highlight: "kushi-highlight",
};

const isBoxStyle = (style: InlineStyle): style is BoxStyle => style in BOX_CLASSES;

/**
 * Holds a whole link. Its `data-from` and `data-to` are the link's range in
 * the line, and, for an external link, `data-url` where it points.
 */
export const LINK_CLASS = "kushi-link";

/** Holds what a link shows while collapsed: its text, underlined. */
const LINK_TEXT_CLASS = "kushi-link-text";

/** Holds a link's source (`[`, `](url)`, `[[`, `]]`), shown only while it is expanded. */
const LINK_MARK_CLASS = "kushi-link-mark";

/**
 * Holds the `#` between an internal link's note and heading, which shows
 * as ` › ` while the link is collapsed (see editor.css). The `#` is in a
 * link-mark element inside it, so it hides with the link's other source.
 */
const LINK_SEPARATOR_CLASS = "kushi-link-separator";

/** Set on a link element while the selection touches it: its source shows. */
const EXPANDED_ATTRIBUTE = "data-expanded";

const STYLE_CLASSES: Readonly<Record<Exclude<InlineStyle, BoxStyle | "link">, string>> = {
  strong: "kushi-strong",
  em: "kushi-em",
  strike: "kushi-strike",
};

const styleClasses = (span: Span): string[] =>
  span.styles.flatMap((style) =>
    isBoxStyle(style) || style === "link" ? [] : [STYLE_CLASSES[style]],
  );

/** `raw` in a span element with `classes`, or a bare text node when there are none. */
const wrap = (raw: string, classes: readonly string[]): Node => {
  if (classes.length === 0) return document.createTextNode(raw);
  const element = document.createElement("span");
  element.className = classes.join(" ");
  element.append(raw);
  return element;
};

/** `raw` in an element of `className` that is drawn outside the line's text flow. */
const hanging = (raw: string, className: string): HTMLElement => {
  const element = document.createElement("span");
  element.className = className;
  element.setAttribute(HANGING_ATTRIBUTE, "");
  element.append(raw);
  return element;
};

/**
 * Draws one span of a line. Inside a code span, the strong, em and strike
 * styles are on the code element around it, so they are left off here.
 */
const renderSpan = (text: string, span: Span, inCode: boolean): Node => {
  const raw = text.slice(span.from, span.to);
  const classes = inCode ? [] : styleClasses(span);
  switch (span.role) {
    case "text":
      return wrap(raw, classes);
    case "mark":
      return wrap(raw, [...classes, MARK_CLASS]);
    case "link-mark":
      return wrap(raw, [...classes, LINK_MARK_CLASS]);
    case "link-separator": {
      const element = document.createElement("span");
      element.className = [...classes, LINK_SEPARATOR_CLASS].join(" ");
      element.append(wrap(raw, [LINK_MARK_CLASS]));
      return element;
    }
    case "heading-mark":
      return hanging(raw, HEADING_MARK_CLASS);
    case "line-mark":
      return hanging(raw, LINE_MARK_CLASS);
    case "hanging-space":
      return hanging(raw, HANGING_SPACE_CLASS);
    default:
      return unreachable(span.role);
  }
};

/**
 * Draws a line's spans. Each link's spans go into one link element, its
 * text in a link-text element between its marks, so the link can collapse
 * and expand as a whole. A code span or highlight around a whole link is
 * drawn in pieces on either side of it and inside it.
 */
const renderSpans = (text: string, spans: readonly Span[]): Node[] => {
  const nodes: Node[] = [];
  for (let index = 0; index < spans.length;) {
    const link = spans[index]?.link;
    let end = index + 1;
    while (end < spans.length && spans[end]?.link?.from === link?.from) end += 1;
    const group = spans.slice(index, end);
    index = end;
    if (link === undefined) {
      nodes.push(...renderBoxes(text, group));
      continue;
    }
    const element = document.createElement("span");
    element.className = LINK_CLASS;
    element.dataset["from"] = String(link.from);
    element.dataset["to"] = String(link.to);
    if (link.kind === "external") element.dataset["url"] = link.url;
    const inText = (span: Span) => span.role !== "link-mark";
    const before = group.findIndex(inText);
    const after = group.findLastIndex(inText) + 1;
    const linkText = document.createElement("span");
    linkText.className = LINK_TEXT_CLASS;
    linkText.append(...renderBoxes(text, group.slice(before, after)));
    element.append(
      ...renderBoxes(text, group.slice(0, before)),
      linkText,
      ...renderBoxes(text, group.slice(after)),
    );
    nodes.push(element);
  }
  return nodes;
};

/**
 * Draws spans outside links, or within one part of a link. Consecutive
 * spans inside the same code span or highlight (delimiters and content) go
 * into one element for it, nested in the order the styles are, outermost
 * first. Two code spans or two highlights are never adjacent, since one
 * delimiter run cannot both close one and open the next. A code element
 * carries the styles around it, as its content is drawn without them.
 */
const renderBoxes = (
  text: string,
  spans: readonly Span[],
  boxed: ReadonlySet<BoxStyle> = new Set(),
): Node[] => {
  const nodes: Node[] = [];
  for (let index = 0; index < spans.length;) {
    const span = spans[index] ?? panic(`no span ${index}`);
    const box = span.styles.filter(isBoxStyle).find((style) => !boxed.has(style));
    if (box === undefined) {
      nodes.push(renderSpan(text, span, boxed.has("code")));
      index += 1;
      continue;
    }
    let end = index + 1;
    while (spans[end]?.styles.includes(box) === true) end += 1;
    const element = document.createElement("span");
    const carried = box === "code" ? styleClasses(span) : [];
    element.className = [BOX_CLASSES[box], ...carried].join(" ");
    element.append(...renderBoxes(text, spans.slice(index, end), new Set([...boxed, box])));
    nodes.push(element);
    index = end;
  }
  return nodes;
};

/**
 * Draws one line of raw text as an element. Its text content is exactly the
 * line's raw text; an empty line holds a `<br>` so the caret can sit on it.
 * `indentUnit` is the note's list indent (`listIndentUnit`).
 */
export const renderLine = (text: string, indentUnit: number): HTMLElement => {
  const description = describeLine(text, indentUnit);
  const element = document.createElement("div");
  element.className = LINE_CLASS;
  element.dataset["kind"] = description.kind;
  if (description.kind === "heading") element.dataset["level"] = String(description.level);
  if (description.kind === "list-item" || description.kind === "list-continuation") {
    element.style.setProperty("--list-level", String(description.level));
  }
  if (text === "") {
    element.append(document.createElement("br"));
  } else {
    element.append(...renderSpans(text, description.spans));
  }
  return element;
};

/** The note's list indent unit, which sets the level of every indented list line. */
const indentUnitOf = (note: NoteText): number =>
  listIndentUnit(note.lines.map((line) => line.text));

/** Where `root` keeps the indent unit its lines were drawn with. */
const INDENT_UNIT_KEY = "indentUnit";

/** Draws every line of the note into `root`. */
export const renderNote = (root: HTMLElement, note: NoteText): void => {
  const unit = indentUnitOf(note);
  root.dataset[INDENT_UNIT_KEY] = String(unit);
  root.replaceChildren(...note.lines.map((line) => renderLine(line.text, unit)));
};

/**
 * Redraws only the lines an edit touched; every other line element stays as
 * it is. When the edit changed the note's indent unit, every line's level
 * may have changed, so the whole note is redrawn.
 */
export const renderChange = (root: HTMLElement, note: NoteText, change: LineChange): void => {
  const { from, removed, inserted } = change;
  if (removed === 0 && inserted === 0) return;
  const unit = indentUnitOf(note);
  if (root.dataset[INDENT_UNIT_KEY] !== String(unit)) {
    renderNote(root, note);
    return;
  }
  const old = Array.from(root.children).slice(from, from + removed);
  if (old.length !== removed) {
    panic(`the editor draws ${root.children.length} lines; an edit replaced ${from}+${removed}`);
  }
  const fresh = note.lines.slice(from, from + inserted).map((line) => renderLine(line.text, unit));
  const next = root.children[from + removed] ?? null;
  for (const element of old) element.remove();
  const fragment = new DocumentFragment();
  fragment.append(...fresh);
  root.insertBefore(fragment, next);
  if (root.children.length !== note.lines.length) {
    panic(`the editor draws ${root.children.length} lines but the note has ${note.lines.length}`);
  }
};

/**
 * Shows the raw `#`s of the heading the caret is at the start of (anywhere
 * from column 0 to the end of its `#`s and spaces), and the level marker on
 * every other heading. Both hang outside the text, so nothing moves.
 */
export const showHeadingSource = (
  root: HTMLElement,
  note: NoteText,
  selection: Selection,
): void => {
  const target = headingStartAt(note, selection);
  const element = target === undefined ? undefined : root.children[target];
  for (const shown of root.querySelectorAll(`:scope > [${SOURCE_ATTRIBUTE}]`)) {
    if (shown !== element) shown.removeAttribute(SOURCE_ATTRIBUTE);
  }
  element?.setAttribute(SOURCE_ATTRIBUTE, "");
};

/** The heading line whose `#`s the caret is in or right after, if any. */
const headingStartAt = (note: NoteText, selection: Selection): number | undefined => {
  if (!isCollapsed(selection)) return undefined;
  const { line, column } = selection.focus;
  const markEnd = headingMarkEnd(lineText(note, line));
  return markEnd !== undefined && column <= markEnd ? line : undefined;
};

/**
 * Expands every link the selection touches (the caret anywhere from before
 * its `[` to after its `)`, or a selection over it) and collapses the rest.
 * The only caret move that changes the layout, on purpose.
 */
export const showLinkSource = (root: HTMLElement, selection: Selection): void => {
  const { start, end } = orderedRange(selection);
  const expand = new Set<Element>();
  for (let line = start.line; line <= end.line; line++) {
    for (const link of root.children[line]?.querySelectorAll<HTMLElement>(`.${LINK_CLASS}`) ?? []) {
      const range = { from: Number(link.dataset["from"]), to: Number(link.dataset["to"]) };
      if (selectionTouches(selection, line, range)) expand.add(link);
    }
  }
  for (const shown of root.querySelectorAll(`[${EXPANDED_ATTRIBUTE}]`)) {
    if (!expand.has(shown)) shown.removeAttribute(EXPANDED_ATTRIBUTE);
  }
  for (const link of expand) link.setAttribute(EXPANDED_ATTRIBUTE, "");
};
