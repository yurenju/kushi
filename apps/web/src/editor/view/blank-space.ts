/** The blank space around an editor's text on its page: a press there writes in the text too. */
import type { Position } from "@kushi/core/editor/core/index.ts";
import { embedAround, FIGURES_CLASS, positionFromDom, TABLE_CLASS } from "./dom-position.ts";
import { positionNear, type WindowPoint } from "./drop-line.ts";

/** The page an editor's text is on. */
export type BlankSpace = {
  /** What the editor is in, with nothing else in it beside the text. */
  readonly page: HTMLElement;
  /** Whether beside the text counts now, not only below it: not where the margins are so narrow that it is pressed by mistake. */
  readonly hasSides: () => boolean;
};

/** Has a press on an element of the page that is not around the editor be one on blank space: on its own box, not on what is in it. */
export const BLANK_ATTRIBUTE = "data-blank-space";

/** Where `point` is of the text `root`: below its last line, beside it, or on it, taken as on it above. */
export type BesideText = "below" | "left" | "right" | "on";

export const besideText = (root: HTMLElement, { x, y }: WindowPoint): BesideText => {
  const { left, right, bottom } = root.getBoundingClientRect();
  if (y >= bottom) return "below";
  if (x < left) return "left";
  return x >= right ? "right" : "on";
};

export type BlankSpaceHandlers = {
  /** Blank space was pressed; `extend` with Shift held. Returns whether the press goes on, as a drag. */
  readonly onPress: (point: WindowPoint, extend: boolean) => boolean;
  /** The pointer is at `point` with the button still down, each frame: `moved` since the last, or not, as the page may scroll under it. */
  readonly onDrag: (point: WindowPoint, moved: boolean) => void;
  readonly onRelease: () => void;
};

/** Listens for presses on the blank space around `root`. Returns a function that stops. */
export const attachBlankSpace = (
  root: HTMLElement,
  { page, hasSides }: BlankSpace,
  handlers: BlankSpaceHandlers,
): (() => void) => {
  let stopDrag: (() => void) | undefined;

  const isBlank = (event: MouseEvent): boolean => {
    const { target } = event;
    if (!(target instanceof Element) || root.contains(target)) return false;
    if (!target.contains(root) && !target.hasAttribute(BLANK_ATTRIBUTE)) return false;
    const point = { x: event.clientX, y: event.clientY };
    if (point.y < root.getBoundingClientRect().top) return false;
    const where = besideText(root, point);
    return where === "below" || (where !== "on" && hasSides());
  };

  const drag = (from: WindowPoint) => {
    let point = from;
    let hasMoved = false;
    let toTell = false;
    const tell = () => {
      const moved = toTell;
      toTell = false;
      handlers.onDrag(point, moved);
    };
    let frame = requestAnimationFrame(function next() {
      // A press alone stays where it put the caret.
      if (hasMoved) tell();
      frame = requestAnimationFrame(next);
    });
    const over = new AbortController();
    const { signal } = over;
    const end = () => {
      stopDrag = undefined;
      over.abort();
      cancelAnimationFrame(frame);
    };
    const release = () => {
      if (toTell) tell();
      end();
      handlers.onRelease();
    };
    const onMove = (event: MouseEvent) => {
      // The button can be released outside the window, where no mouseup reaches us.
      if ((event.buttons & 1) === 0) {
        release();
        return;
      }
      if (event.clientX === point.x && event.clientY === point.y) return;
      point = { x: event.clientX, y: event.clientY };
      hasMoved = true;
      toTell = true;
    };
    document.addEventListener("mousemove", onMove, { signal });
    document.addEventListener("mouseup", release, { signal });
    stopDrag = end;
  };

  /** Whether a menu or a panel was open as what is pressed now went down: a finger's tap has closed it by its mousedown. */
  let closesOne = false;
  const onPointerDown = () => {
    closesOne = document.querySelector('[popover="auto"]:popover-open') !== null;
  };

  const onMouseDown = (event: MouseEvent) => {
    // The press is for closing that, and who shows it says where the focus goes.
    if (closesOne) return;
    // Ctrl+click is a right click on a Mac.
    if (event.button !== 0 || event.ctrlKey || event.defaultPrevented || !isBlank(event)) return;
    event.preventDefault();
    const point = { x: event.clientX, y: event.clientY };
    stopDrag?.();
    if (handlers.onPress(point, event.shiftKey)) drag(point);
  };

  page.addEventListener("pointerdown", onPointerDown);
  page.addEventListener("mousedown", onMouseDown);
  return () => {
    stopDrag?.();
    page.removeEventListener("pointerdown", onPointerDown);
    page.removeEventListener("mousedown", onMouseDown);
  };
};

/**
 * The place in the text `root` a click at `point` would find, or beside the
 * text, one at that edge of it; `found` is how the browser has it. `wraps`
 * when it is in a line's own text, which has rows: not in a table, an image or
 * a note embedded, which count as one.
 */
export const pointInText = (
  root: HTMLElement,
  { x, y }: WindowPoint,
  where: BesideText,
):
  | { readonly position: Position; readonly wraps: boolean; readonly found?: CaretPosition }
  | undefined => {
  const { left, right, top, bottom } = root.getBoundingClientRect();
  const row = Math.min(Math.max(y, top + 1), bottom - 1);
  /** The place found at `column` of the window. */
  const at = (column: number) => {
    // Safari got it late.
    const found =
      "caretPositionFromPoint" in document ? document.caretPositionFromPoint(column, row) : null;
    return found !== null && root.contains(found.offsetNode) ? found : undefined;
  };
  // A row's end is found from its start: what a click finds there may be the next row's start.
  const start = at(where === "on" ? x : left + 1);
  if (start === undefined) {
    const position = positionNear(root, { x, y: row });
    return position && { position, wraps: true };
  }
  const node =
    start.offsetNode instanceof Element ? start.offsetNode : start.offsetNode.parentElement;
  const figures = node?.closest(`.${FIGURES_CLASS}`);
  if (figures != null) {
    // An image is under the line that embeds it, and belongs to its end.
    const line = figures.previousElementSibling;
    const position =
      line === null ? undefined : positionFromDom(root, line, line.childNodes.length);
    return position && { position, wraps: false };
  }
  const isRow = node?.closest(`.${TABLE_CLASS}`) != null;
  const end = isRow && where === "right" ? (at(right - 1) ?? start) : start;
  const position = positionFromDom(root, end.offsetNode, end.offset);
  if (position === undefined) return undefined;
  const wraps = !isRow && embedAround(root, start.offsetNode) === undefined;
  return { position, wraps, found: end };
};
