import { panic } from "@kushi/core/lib/result/index.ts";
import {
  CELL_BREAK_CLASS,
  CELL_CLASS,
  LINE_CLASS,
  lineBreakOf,
  TABLE_SCROLL_CLASS,
} from "./dom-position.ts";
import { pinnedEndBeside } from "./table-pins.ts";

/** The part of the window what is typed can be seen in: not under a phone's keyboard, or bars. */
export type TypingArea = {
  /**
   * Its top and bottom now, as `getBoundingClientRect` counts; undefined to
   * leave the page where it is.
   */
  readonly now: () => { readonly top: number; readonly bottom: number } | undefined;
  /** What scrolls to bring the caret into it now; undefined, as when left out, for the page. */
  readonly scroller?: () => HTMLElement | undefined;
  /**
   * Whether a press that puts the caret outside it scrolls there too, at this
   * moment: a finger's does, as its keyboard may cover the line. Under a
   * mouse the page must not move.
   */
  readonly followsPress: () => boolean;
  /** Calls `listener` each time it may have changed. Returns a function that unsubscribes. */
  readonly onChange: (listener: () => void) => () => void;
};

/** The plane an editor is on that is drawn larger or smaller, and moved, by a transform: a canvas (白板). */
export type Plane = {
  /** How many pixels of the window one of the plane's takes now. */
  readonly scale: () => number;
  /** Brings `box`, where the caret is drawn as it is typed at or moved, into sight. */
  readonly reveal: (box: DOMRect) => void;
};

/**
 * The drawn caret: 2px wide and blinking at `duration-blink`, which the
 * native caret cannot do. The native caret stays in place but transparent,
 * so the IME still positions its candidate window from it.
 */
export type Caret = {
  /** Moves the caret to the DOM selection and restarts the blink, or hides it. */
  readonly update: () => void;
  /** Whether it was drawn when last updated. */
  readonly isDrawn: () => boolean;
  /** Scrolls the caret into view. False when no caret is drawn, as for a selected range. */
  readonly reveal: () => boolean;
  /**
   * Scrolls the page, or the typing area's own scroller, so the caret is in the area, or on
   * a plane shows it there; not at all when it is in sight, or none is drawn. Only the page moves, not the selection, so
   * an IME goes on composing.
   */
  readonly follow: () => void;
  /** Scrolls the selection's focus into view, of a selected range too. */
  readonly revealFocus: () => void;
  readonly destroy: () => void;
};

export const CARET_CLASS = "kushi-caret";

/** What the caret keeps to the typing area's edges: the rest of its line, and a little air. */
const AIR = 12;

export const createCaret = (
  container: HTMLElement,
  root: HTMLElement,
  { typingArea, plane }: { readonly typingArea?: TypingArea; readonly plane?: Plane } = {},
  /** How far below where it ends up `node` is drawn now, as something folds (fold-motion.ts). */
  offsetOf: (node: Node) => number = () => 0,
): Caret => {
  const element = document.createElement("div");
  element.className = CARET_CLASS;
  element.setAttribute("aria-hidden", "true");
  element.hidden = true;
  container.append(element);

  /** Draws the caret at `rect`, or hides it. */
  const place = (rect: { left: number; top: number; height: number } | undefined) => {
    const scale = plane?.scale() ?? 1;
    if (rect === undefined) {
      element.hidden = true;
      return;
    }
    const origin = container.getBoundingClientRect();
    element.hidden = false;
    // The text may still be on its way there.
    const { focusNode } = document.getSelection() ?? {};
    const offset = focusNode == null ? 0 : offsetOf(focusNode);
    element.style.translate = `${(rect.left - origin.left) / scale}px ${(rect.top - origin.top) / scale - offset}px`;
    element.style.blockSize = `${rect.height / scale}px`;
  };

  const update = () => {
    place(caretRect(root, plane?.scale() ?? 1));
    if (element.hidden) return;
    // Stay solid right after a move, then blink again from the start.
    for (const animation of element.getAnimations()) animation.currentTime = 0;
  };

  // Both from the top of what scrolls, which a keyboard may move, the caret in it.
  const scroller = () => typingArea?.scroller?.();
  const origin = () => scroller()?.getBoundingClientRect().top ?? 0;
  const areaNow = () => {
    const now = typingArea?.now();
    const from = origin();
    return now && { top: now.top - from, bottom: now.bottom - from };
  };
  const placeOfCaret = () => {
    const { top, bottom } = element.getBoundingClientRect();
    const from = origin();
    return { top: top - from, bottom: bottom - from };
  };

  const reveal = () => {
    if (element.hidden) return false;
    element.scrollIntoView({ block: "nearest", inline: "nearest" });
    return true;
  };

  const revealFocus = () => {
    const selection = document.getSelection();
    if (selection === null || selection.focusNode === null) return;
    const focus = document.createRange();
    focus.setStart(selection.focusNode, selection.focusOffset);
    // Drawn there only while it scrolls: a range has no caret.
    place(rangeRect(root, focus, plane?.scale() ?? 1));
    if (plane === undefined) reveal();
    else if (!element.hidden) plane.reveal(element.getBoundingClientRect());
    update();
  };

  const follow = () => {
    if (plane !== undefined) {
      if (!element.hidden) plane.reveal(element.getBoundingClientRect());
      return;
    }
    area = areaNow();
    if (area === undefined || element.hidden) return;
    const { top, bottom } = placeOfCaret();
    const below = bottom + AIR - area.bottom;
    const above = top - AIR - area.top;
    // Too low an area for both: the top is what counts.
    const by = above < 0 ? above : Math.min(Math.max(below, 0), above);
    if (by !== 0) (scroller() ?? window).scrollBy({ top: by, behavior: "instant" });
  };

  /** The typing area as last heard of. */
  let area = areaNow();
  // A keyboard coming up over the caret, or a notice. Someone who scrolled
  // away from the caret to read stays there.
  const stopWatching = typingArea?.onChange(() => {
    const before = area;
    area = areaNow();
    if (before === undefined || element.hidden) return;
    const { top, bottom } = placeOfCaret();
    if (bottom > before.top && top < before.bottom) follow();
  });

  return {
    update,
    isDrawn: () => !element.hidden,
    reveal,
    follow,
    revealFocus,
    destroy: () => {
      stopWatching?.();
      element.remove();
    },
  };
};

/** Where in the window the collapsed selection is, in text drawn `scale` times its size, or undefined when there is no caret to draw. */
const caretRect = (
  root: HTMLElement,
  scale: number,
): { left: number; top: number; height: number } | undefined => {
  const selection = document.getSelection();
  if (
    document.activeElement !== root ||
    selection === null ||
    selection.rangeCount === 0 ||
    !selection.isCollapsed ||
    selection.focusNode === null ||
    !root.contains(selection.focusNode)
  ) {
    return undefined;
  }
  const rect = rangeRect(root, selection.getRangeAt(0), scale);
  // Scrolled out of its table, it is not over what is beside the table, nor over the first column.
  const { focusNode } = selection;
  const around = focusNode instanceof Element ? focusNode : focusNode.parentElement;
  const scroller = around?.closest(`.${TABLE_SCROLL_CLASS}`)?.getBoundingClientRect();
  const cell = around?.closest(`.${CELL_CLASS}`);
  const pinnedEnd = cell == null ? undefined : pinnedEndBeside(cell);
  const isOut =
    rect !== undefined &&
    scroller !== undefined &&
    (rect.left < (pinnedEnd ?? scroller.left) - 1 || rect.left > scroller.right + 1);
  return isOut ? undefined : rect;
};

/** Where a caret at `range`, a collapsed one in the editor, is drawn (see `caretRect`). */
const rangeRect = (
  root: HTMLElement,
  range: Range,
  scale: number,
): { left: number; top: number; height: number } | undefined => {
  if (!root.contains(range.startContainer)) return undefined;
  const rect = range.getClientRects()[0];
  if (rect !== undefined && rect.height > 0) {
    return { left: rect.left, top: rect.top, height: rect.height };
  }
  // No text in the line's flow to measure: the line is empty, or all its
  // text hangs outside it (`- `). Its <br> (see render.ts) is where the text
  // will start; the line itself starts before its indent and padding.
  const node = range.startContainer;
  const line = (node instanceof Element ? node : node.parentElement)?.closest(`.${LINE_CLASS}`);
  if (line == null) return undefined;
  if (line instanceof HTMLElement && line.dataset["kind"] === "blank") {
    // A blank line is only paragraph-gap tall, and its caret fills it.
    const { left, top, height } = line.getBoundingClientRect();
    return { left, top, height };
  }
  // In a table's cell the caret is right before a <br>: its own, or the one a <br> is drawn as.
  const next = node instanceof Element ? node.childNodes[range.startOffset] : undefined;
  const inCell =
    next instanceof HTMLBRElement
      ? next
      : next instanceof Element && next.classList.contains(CELL_BREAK_CLASS)
        ? next.lastElementChild
        : null;
  const lineBreak = inCell ?? lineBreakOf(line) ?? line;
  const { left, top, height } = lineBreak.getBoundingClientRect();
  // Firefox's <br> is as tall as the line, Chromium's as the font. Text is
  // centred in its line, so centre a caret of the font's height.
  const fontHeight = fontHeightOf(lineBreak.parentElement ?? line) * scale;
  return { left, top: top + (height - fontHeight) / 2, height: fontHeight };
};

/** How tall the browser draws a caret beside text in `element`'s font. */
const fontHeightOf = (element: Element): number => {
  const context =
    document.createElement("canvas").getContext("2d") ?? panic("no 2d canvas to measure a font");
  context.font = getComputedStyle(element).font;
  const { fontBoundingBoxAscent, fontBoundingBoxDescent } = context.measureText("");
  return fontBoundingBoxAscent + fontBoundingBoxDescent;
};
