/** Where images dragged over an editor would go: the place in its text, and the line that shows it. */
import type { ImagePlace, Position } from "@kushi/core/editor/core/index.ts";
import { CELL_CLASS, FIGURES_CLASS, lineElementsOf, positionFromDom } from "./dom-position.ts";

/** A point of the window, as an event of the pointer has it. */
export type WindowPoint = { readonly x: number; readonly y: number };

export const DROP_LINE_CLASS = "kushi-drop-line";

const isDrawn = (element: Element): boolean => element.getBoundingClientRect().height > 0;

/** How far `x` is from `element`, sideways. */
const besideBy = (element: Element, x: number): number => {
  const { left, right } = element.getBoundingClientRect();
  return Math.max(left - x, x - right, 0);
};

/**
 * The place in the text of `root` nearest to `point`, wherever around it that
 * is: on the line at its height, in a table in the cell nearest to it. Good
 * enough for what goes on a line of its own; not the character under it.
 */
export const positionNear = (root: HTMLElement, { x, y }: WindowPoint): Position | undefined => {
  const lines = lineElementsOf(root).filter(isDrawn);
  const line = lines.findLast((each) => each.getBoundingClientRect().top <= y) ?? lines[0];
  if (line === undefined) return undefined;
  const [cell] = Array.from(line.querySelectorAll(`.${CELL_CLASS}`)).toSorted(
    (a, b) => besideBy(a, x) - besideBy(b, x),
  );
  return positionFromDom(root, cell ?? line, 0);
};

export type DropLine = {
  /** Draws it where images put at `place` would go. */
  readonly show: (place: ImagePlace) => void;
  readonly hide: () => void;
};

/** The line, in `container`, around the text `root`. */
export const createDropLine = (container: HTMLElement, root: HTMLElement): DropLine => {
  const element = document.createElement("div");
  element.className = DROP_LINE_CLASS;
  element.setAttribute("aria-hidden", "true");

  const drawAt = (left: number, right: number, y: number) => {
    const origin = container.getBoundingClientRect();
    element.style.translate = `${left - origin.left}px ${y - origin.top}px`;
    element.style.inlineSize = `${right - left}px`;
    if (!element.isConnected) container.append(element);
  };

  const show = (place: ImagePlace) => {
    const lines = lineElementsOf(root);
    if (place.kind === "cell") {
      const { line, index } = place.place;
      const cell = lines[line]?.querySelectorAll(`.${CELL_CLASS}`)[index];
      if (cell === undefined) return;
      const { left, right, bottom } = cell.getBoundingClientRect();
      drawAt(left, right, bottom);
      return;
    }
    // One in folded content goes under what is seen of it.
    const line = lines.slice(0, place.line + 1).findLast(isDrawn);
    if (line === undefined) return;
    const box = line.getBoundingClientRect();
    const start = box.left + Number.parseFloat(getComputedStyle(line).paddingInlineStart);
    const figures = line.nextElementSibling;
    const under = figures?.classList.contains(FIGURES_CLASS) === true ? figures : line;
    const y = place.on ? (box.top + box.bottom) / 2 : under.getBoundingClientRect().bottom;
    drawAt(start, root.getBoundingClientRect().right, y);
  };

  return { show, hide: () => element.remove() };
};
