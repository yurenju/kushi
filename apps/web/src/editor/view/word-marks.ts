/**
 * Marks on words of the text an editor draws (重複的字詞), with the CSS Custom
 * Highlight API: nothing in the DOM is another, so neither the note, what is
 * copied of it nor its undo history knows of them (editor.css has their looks).
 */
import type { WordPlace } from "@kushi/core/editor/core/index.ts";
import {
  isFoldedAway,
  LINE_CLASS,
  lineElementsOf,
  TABLE_SCROLL_CLASS,
  textNodesOf,
} from "./dom-position.ts";
import type { WindowPoint } from "./drop-line.ts";

/**
 * How a word is marked: `word`, in one of the colours; `each`, in the strong
 * one of it, as all places of the word pointed at are; `now`, the one place
 * looked at.
 */
export type WordMark = {
  readonly place: WordPlace;
  readonly as: "word" | "each" | "now";
  readonly colour: number;
};

/** Over the other marks: `now` is one of `each`. */
const PRIORITIES = { word: 1, each: 2, now: 3 } as const;

/** The text around the word looked at, fainter. */
const AROUND = "kushi-word-around";

const nameOf = ({ as, colour }: WordMark): string =>
  as === "now" ? "kushi-word-now" : `kushi-${as}-${colour + 1}`;

/** The page has one highlight of each name: the editors that mark words share it. */
const highlightNamed = (name: string, priority: number): Highlight => {
  const there = CSS.highlights.get(name);
  if (there !== undefined) return there;
  const highlight = new Highlight();
  highlight.priority = priority;
  CSS.highlights.set(name, highlight);
  return highlight;
};

/** The range of `place` in the line element `line`; undefined where the line is another by now, as while an input method composes. */
const rangeIn = (texts: readonly Text[], { from, to }: WordPlace): Range | undefined => {
  const range = document.createRange();
  let at = 0;
  let isStarted = false;
  for (const node of texts) {
    const end = at + node.length;
    if (!isStarted && from < end) {
      range.setStart(node, from - at);
      isStarted = true;
    }
    if (isStarted && to <= end) {
      range.setEnd(node, to - at);
      return range;
    }
    at = end;
  }
  return undefined;
};

export type WordMarks = {
  /** Draws `marks` in place of those before; with `dimmed`, the text around them is fainter. */
  readonly draw: (marks: readonly WordMark[], dimmed: boolean) => void;
  /** Which of `marks` is drawn at `point` of the window. */
  readonly markAt: (marks: readonly WordMark[], point: WindowPoint) => WordMark | undefined;
  /** The box of the first row of `place`, once a table it is in is scrolled sideways to it; undefined while it is folded away. */
  readonly boxOf: (place: WordPlace) => DOMRect | undefined;
  readonly clear: () => void;
};

/** Marks words of the text in `root`, the element of an editor. */
export const createWordMarks = (root: HTMLElement): WordMarks => {
  let drawn: { readonly highlight: Highlight; readonly range: Range }[] = [];

  const clear = () => {
    for (const { highlight, range } of drawn) highlight.delete(range);
    drawn = [];
  };
  const add = (name: string, priority: number, range: Range) => {
    const highlight = highlightNamed(name, priority);
    highlight.add(range);
    drawn.push({ highlight, range });
  };
  const rangeOf = (place: WordPlace): Range | undefined => {
    const line = lineElementsOf(root)[place.line];
    return line && rangeIn(textNodesOf(line), place);
  };

  return {
    draw: (marks, dimmed) => {
      clear();
      if (dimmed) {
        const all = document.createRange();
        all.selectNodeContents(root);
        add(AROUND, 0, all);
      }
      const lines = lineElementsOf(root);
      const texts = new Map<number, readonly Text[]>();
      for (const mark of marks) {
        const { line } = mark.place;
        const element = lines[line];
        if (element === undefined) continue;
        const inLine = texts.get(line) ?? textNodesOf(element);
        texts.set(line, inLine);
        const range = rangeIn(inLine, mark.place);
        if (range !== undefined) add(nameOf(mark), PRIORITIES[mark.as], range);
      }
    },
    markAt: (marks, { x, y }) => {
      const element = document.elementFromPoint(x, y)?.closest<HTMLElement>(`.${LINE_CLASS}`);
      if (element == null) return undefined;
      // Not one of a note embedded here.
      const line = lineElementsOf(root).indexOf(element);
      if (line === -1) return undefined;
      const texts = textNodesOf(element);
      return marks.find((mark) => {
        if (mark.place.line !== line) return false;
        const boxes = rangeIn(texts, mark.place)?.getClientRects() ?? [];
        return Array.from(boxes).some(
          ({ left, right, top, bottom }) => left <= x && x < right && top <= y && y < bottom,
        );
      });
    },
    boxOf: (place) => {
      const range = rangeOf(place);
      const around = range?.startContainer.parentElement;
      if (range === undefined || around == null || isFoldedAway(around)) return undefined;
      if (around.closest(`.${TABLE_SCROLL_CLASS}`) !== null) {
        around.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
      return range.getClientRects()[0];
    },
    clear,
  };
};
