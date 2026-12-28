import { closingPreview, type Position } from "@kushi/core/editor/core/index.ts";
import { lineElementsOf, lineTextOf, textNodesOf, writeDomSelection } from "./dom-position.ts";

/**
 * Drawn after the text a symbol goes around, while an input method composes
 * the symbol before it: `data-close` is what closes it. It holds no text, as
 * it is not the note's (see editor.css).
 */
export const PREVIEW_CLASS = "kushi-wrap-preview";

/** The name of the highlight the text has meanwhile, as if still selected (see editor.css). */
export const HELD_HIGHLIGHT = "kushi-held";

/**
 * Selected text that stays on screen while an input method composes before
 * it. The browser would replace a selection as the composition starts, so
 * the caret goes before the text instead, and what it looked like selected
 * is drawn. The model keeps the selection.
 */
export type HeldSelection = {
  /** Where the text starts and the input method composes. */
  readonly start: Position;
  /** Draws what closes `typed`, all that is composed so far. Only an attribute changes, so the composition goes on. */
  readonly show: (typed: string) => void;
  /** Takes away what was drawn. Lines the browser composed on are still to be drawn again. */
  readonly release: () => void;
};

/** The text node with the character before (`end`) or after (`start`) `column` of a line, and where in it that is. */
const pointIn = (
  lineElement: HTMLElement,
  column: number,
  edge: "start" | "end",
): { node: Text; offset: number } | undefined => {
  let before = 0;
  for (const node of textNodesOf(lineElement)) {
    const offset = column - before;
    if (edge === "start" ? offset < node.length : offset <= node.length) return { node, offset };
    before += node.length;
  }
  return undefined;
};

/** Puts `element` between the characters at `node` and `offset`. Returns what takes it out again, the text in one node as before. */
const insertAt = (element: HTMLElement, node: Text, offset: number): (() => void) => {
  const rest = offset < node.length ? node.splitText(offset) : undefined;
  node.after(element);
  return () => {
    element.remove();
    if (rest === undefined || node.nextSibling !== rest) return;
    node.appendData(rest.data);
    rest.remove();
  };
};

/** Holds the text from `start` to `end` of the note `root` draws, the caret going before it. */
export const holdSelection = (
  root: HTMLElement,
  start: Position,
  end: Position,
): HeldSelection | undefined => {
  const lines = lineElementsOf(root);
  const first = lines[start.line];
  const last = lines[end.line];
  const endPoint = last && pointIn(last, end.column, "end");
  if (first === undefined || last === undefined || endPoint === undefined) return undefined;

  const element = document.createElement("span");
  element.className = PREVIEW_CLASS;
  const takeOut = insertAt(element, endPoint.node, endPoint.offset);

  const length = lineTextOf(first).length;
  const highlight = new Highlight();
  CSS.highlights.set(HELD_HIGHLIGHT, highlight);
  /** Highlights the text where it is by now: what is composed before it moved it along its line. */
  const mark = () => {
    const by = lineTextOf(first).length - length;
    const from = pointIn(first, start.column + by, "start");
    const to = pointIn(last, end.column + (first === last ? by : 0), "end");
    highlight.clear();
    if (from === undefined || to === undefined) return;
    const range = document.createRange();
    range.setStart(from.node, from.offset);
    range.setEnd(to.node, to.offset);
    highlight.add(range);
  };
  mark();
  writeDomSelection(root, { anchor: start, focus: start });

  return {
    start,
    show: (typed) => {
      const close = closingPreview(typed);
      if (close === "") delete element.dataset["close"];
      else element.dataset["close"] = close;
      mark();
    },
    release: () => {
      takeOut();
      if (CSS.highlights.get(HELD_HIGHLIGHT) === highlight) {
        CSS.highlights.delete(HELD_HIGHLIGHT);
      }
    },
  };
};
