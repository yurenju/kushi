import { panic, unreachable } from "../../lib/result/index.ts";
import {
  describeLine,
  type EditorDocument,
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

/** Draws one span of a line. Later kinds of Live Rendering add cases here. */
const renderSpan = (text: string, span: Span): Node => {
  const raw = text.slice(span.from, span.to);
  switch (span.role) {
    case "text":
      return document.createTextNode(raw);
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
    element.append(...description.spans.map((span) => renderSpan(text, span)));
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
