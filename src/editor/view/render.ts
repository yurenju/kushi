import { panic, unreachable } from "../../lib/result/index.ts";
import { describeLine, type EditorDocument, type LineChange, type Span } from "../core/index.ts";

export const LINE_CLASS = "kushi-line";

/** Draws one span of a line. Later kinds of Live Rendering add cases here. */
const renderSpan = (text: string, span: Span): Node => {
  switch (span.role) {
    case "text":
      return document.createTextNode(text.slice(span.from, span.to));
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
