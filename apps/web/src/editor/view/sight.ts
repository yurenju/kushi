/**
 * What of the note is in sight at the top of the typing area: kept there as
 * lines above it change elsewhere (in another pane, 窗格, on the same note),
 * and where a pane split from this one begins.
 */
import type { Position } from "@kushi/core/editor/core/index.ts";
import type { TypingArea } from "./caret.ts";
import {
  domFromPosition,
  isFoldedAway,
  LINE_CLASS,
  lineElementsOf,
  lineTextOf,
  NOTE_EMBED_CLASS,
} from "./dom-position.ts";

/** A place in the text, and how far below the top of the typing area the row it is on starts, in pixels (above it when negative). */
export type PlaceInNote = { readonly position: Position; readonly below: number };

export type Sight = {
  /**
   * The start of the first row wholly in sight; undefined while the note's
   * start is, which is where a page not scrolled stays, and with no typing area.
   */
  readonly place: () => PlaceInNote | undefined;
  /** Scrolls so that `place` is as far below the top as it says. */
  readonly show: (place: PlaceInNote) => void;
  /** The line `below` the top of the typing area, or the last above that. */
  readonly lineAt: (below: number) => number | undefined;
  /**
   * `place`, for a change made elsewhere to leave where it is: the one last
   * kept, as long as nothing scrolled since. Taken anew each time, a word
   * would slip down a row with each row typed before it in its line.
   */
  readonly kept: () => PlaceInNote | undefined;
  /** Shows `place`, that one after a change, and keeps it. */
  readonly keep: (place: PlaceInNote) => void;
  /**
   * Does `change`, to what is drawn of notes embedded (嵌入) here, with what
   * is at the top staying there: also where that is a line of such a note.
   */
  readonly holding: (change: () => void) => void;
  /** What was kept may be gone: something was changed here. */
  readonly forget: () => void;
};

/** The first of `count` for which `is` is true, which it is for all after it too; `count` when it is for none. */
const firstOf = (count: number, is: (index: number) => boolean): number => {
  let low = 0;
  let high = count;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (is(middle)) high = middle;
    else low = middle + 1;
  }
  return low;
};

/** Line `line`, or while that is folded away the one that hides it. */
const seenLine = (lines: readonly HTMLElement[], line: number): number => {
  let seen = line;
  const isHidden = () => {
    const element = lines[seen];
    return element !== undefined && isFoldedAway(element);
  };
  while (seen > 0 && isHidden()) seen -= 1;
  return seen;
};

export const createSight = (root: HTMLElement, typingArea: TypingArea | undefined): Sight => {
  const scroller = () => typingArea?.scroller?.() ?? document.scrollingElement;

  /** Where in the window the row `position` is on starts; undefined where nothing is drawn. */
  const rowTop = (position: Position): number | undefined => {
    const range = document.createRange();
    const { node, offset } = domFromPosition(root, position);
    range.setStart(node, offset);
    return range.getClientRects()[0]?.top;
  };
  const lineTop = (line: number) => lineElementsOf(root)[line]?.getBoundingClientRect().top;

  /** Where a line ends in the window; one folded away, where the line that hides it does. */
  const lineBottom = (lines: readonly HTMLElement[], line: number): number =>
    lines[seenLine(lines, line)]?.getBoundingClientRect().bottom ?? 0;

  /** The place last kept, and where the page was scrolled to then. */
  let last:
    | { readonly place: PlaceInNote; readonly at: number; readonly width: number }
    | undefined;

  const sight: Sight = {
    place: () => {
      const top = typingArea?.now()?.top;
      if (top === undefined) return undefined;
      const lines = lineElementsOf(root);
      const line = firstOf(lines.length, (index) => lineBottom(lines, index) > top);
      const element = lines[line];
      if (element === undefined) return undefined;
      const start = element.getBoundingClientRect().top;
      if (start >= top) {
        return line === 0 ? undefined : { position: { line, column: 0 }, below: start - top };
      }
      // A long line the top goes through: its first row below that.
      const length = lineTextOf(element).length;
      const column = firstOf(length, (at) => (rowTop({ line, column: at }) ?? -Infinity) >= top);
      // The line's first row starts a little lower than the line does, which `show` goes by.
      const row = column === 0 || column === length ? undefined : rowTop({ line, column });
      return row === undefined
        ? { position: { line, column: 0 }, below: start - top }
        : { position: { line, column }, below: row - top };
    },
    show: ({ position, below }) => {
      const top = typingArea?.now()?.top;
      if (top === undefined) return;
      // Folded away by now, it is the line that hides it that is in sight.
      const lines = lineElementsOf(root);
      const line = seenLine(lines, position.line);
      const isSeen = line === position.line && position.column > 0;
      const now = (isSeen ? rowTop(position) : undefined) ?? lineTop(line);
      if (now === undefined) return;
      const by = now - top - below;
      if (Math.abs(by) >= 1) scroller()?.scrollBy({ top: by, behavior: "instant" });
    },
    lineAt: (below) => {
      const top = typingArea?.now()?.top;
      if (top === undefined) return undefined;
      const lines = lineElementsOf(root);
      const after = firstOf(lines.length, (index) => {
        const box = lines[seenLine(lines, index)]?.getBoundingClientRect();
        return (box?.top ?? 0) > top + below;
      });
      return Math.max(after - 1, 0);
    },
    kept: () => {
      const same = last?.at === scroller()?.scrollTop && last?.width === root.clientWidth;
      return same && last !== undefined ? last.place : sight.place();
    },
    keep: (place) => {
      sight.show(place);
      last = { place, at: scroller()?.scrollTop ?? 0, width: root.clientWidth };
    },
    holding: (change) => {
      const top = typingArea?.now()?.top;
      const lines = lineElementsOf(root);
      const line =
        top === undefined ? 0 : firstOf(lines.length, (index) => lineBottom(lines, index) > top);
      // A page at its start stays there.
      if (top === undefined || (line === 0 && (lineTop(0) ?? 0) >= top)) {
        change();
        return;
      }
      const above = lines[line - 1]?.closest(`.${NOTE_EMBED_CLASS}`);
      const embedded = above?.querySelectorAll<HTMLElement>(`.${LINE_CLASS}`) ?? [];
      const seen = [...embedded, ...lines.slice(line, line + 1)]
        .map((element) => ({ element, box: element.getBoundingClientRect() }))
        .filter(({ box }) => box.height > 0 && box.bottom > top);
      change();
      const held = seen.find(({ element }) => element.isConnected && root.contains(element));
      if (held === undefined) return;
      const by = held.element.getBoundingClientRect().top - held.box.top;
      if (Math.abs(by) >= 1) scroller()?.scrollBy({ top: by, behavior: "instant" });
    },
    forget: () => {
      last = undefined;
    },
  };
  return sight;
};
