import { panic, unreachable } from "../../lib/result/index.ts";
import {
  describeLine,
  type EditorDocument,
  type InlineStyle,
  isCollapsed,
  type LineChange,
  lineText,
  type Selection,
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

/** Holds an inline delimiter (`**`, `*`, `` ` ``), always drawn faint. */
const MARK_CLASS = "kushi-mark";

/** Holds a whole code span, backticks included, so it gets one background. */
const CODE_CLASS = "kushi-code";

const STYLE_CLASSES: Readonly<Record<Exclude<InlineStyle, "code">, string>> = {
  strong: "kushi-strong",
  em: "kushi-em",
};

const styleClasses = (span: Span): string[] =>
  span.styles.flatMap((style) => (style === "code" ? [] : [STYLE_CLASSES[style]]));

/** `raw` in a span element with `classes`, or a bare text node when there are none. */
const wrap = (raw: string, classes: readonly string[]): Node => {
  if (classes.length === 0) return document.createTextNode(raw);
  const element = document.createElement("span");
  element.className = classes.join(" ");
  element.append(raw);
  return element;
};

/**
 * Draws one span of a line. Inside a code span, the strong and em styles
 * are on the code element around it, so they are left off here.
 */
const renderSpan = (text: string, span: Span, inCode: boolean): Node => {
  const raw = text.slice(span.from, span.to);
  const classes = inCode ? [] : styleClasses(span);
  switch (span.role) {
    case "text":
      return wrap(raw, classes);
    case "mark":
      return wrap(raw, [...classes, MARK_CLASS]);
    case "heading-mark": {
      const mark = document.createElement("span");
      mark.className = HEADING_MARK_CLASS;
      mark.setAttribute(HANGING_ATTRIBUTE, "");
      mark.append(raw);
      return mark;
    }
    default:
      return unreachable(span.role);
  }
};

/**
 * Draws a line's spans. Consecutive code spans (backticks and content) go
 * into one code element; two code spans are never adjacent, since a
 * backtick run cannot both close one and open the next.
 */
const renderSpans = (text: string, spans: readonly Span[]): Node[] => {
  const nodes: Node[] = [];
  let code: HTMLElement | undefined;
  for (const span of spans) {
    if (!span.styles.includes("code")) {
      code = undefined;
      nodes.push(renderSpan(text, span, false));
      continue;
    }
    if (code === undefined) {
      code = document.createElement("span");
      code.className = [CODE_CLASS, ...styleClasses(span)].join(" ");
      nodes.push(code);
    }
    code.append(renderSpan(text, span, true));
  }
  return nodes;
};

/**
 * Draws one line of raw text as an element. Its text content (outside
 * decorations) is exactly the line's raw text; an empty line holds a `<br>`
 * so the caret can sit on it.
 */
export const renderLine = (text: string): HTMLElement => {
  const description = describeLine(text);
  const element = document.createElement("div");
  element.className = LINE_CLASS;
  element.dataset["kind"] = description.kind;
  if (description.kind === "heading") element.dataset["level"] = String(description.level);
  if (text === "") {
    element.append(document.createElement("br"));
  } else {
    element.append(...renderSpans(text, description.spans));
  }
  return element;
};

/** Draws every line of the note into `root`. */
export const renderDocument = (root: HTMLElement, doc: EditorDocument): void => {
  root.replaceChildren(...doc.lines.map((line) => renderLine(line.text)));
};

/** Redraws only the lines an edit touched; every other line element stays as it is. */
export const renderChange = (root: HTMLElement, doc: EditorDocument, change: LineChange): void => {
  const { from, removed, inserted } = change;
  if (removed === 0 && inserted === 0) return;
  const old = Array.from(root.children).slice(from, from + removed);
  if (old.length !== removed) {
    panic(`the editor draws ${root.children.length} lines; an edit replaced ${from}+${removed}`);
  }
  const fresh = doc.lines.slice(from, from + inserted).map((line) => renderLine(line.text));
  const next = root.children[from + removed] ?? null;
  for (const element of old) element.remove();
  const fragment = new DocumentFragment();
  fragment.append(...fresh);
  root.insertBefore(fragment, next);
  if (root.children.length !== doc.lines.length) {
    panic(`the editor draws ${root.children.length} lines but the note has ${doc.lines.length}`);
  }
};

/**
 * Shows the raw `#`s of the heading the caret is at the start of (anywhere
 * from column 0 to the end of its `#`s and spaces), and the level marker on
 * every other heading. Both hang outside the text, so nothing moves.
 */
export const showHeadingSource = (
  root: HTMLElement,
  doc: EditorDocument,
  selection: Selection,
): void => {
  const target = headingStartAt(doc, selection);
  const element = target === undefined ? undefined : root.children[target];
  for (const shown of root.querySelectorAll(`:scope > [${SOURCE_ATTRIBUTE}]`)) {
    if (shown !== element) shown.removeAttribute(SOURCE_ATTRIBUTE);
  }
  element?.setAttribute(SOURCE_ATTRIBUTE, "");
};

/** The heading line whose `#`s the caret is in or right after, if any. */
const headingStartAt = (doc: EditorDocument, selection: Selection): number | undefined => {
  if (!isCollapsed(selection)) return undefined;
  const { line, column } = selection.focus;
  const [first] = describeLine(lineText(doc, line)).spans;
  return first?.role === "heading-mark" && column <= first.to ? line : undefined;
};
