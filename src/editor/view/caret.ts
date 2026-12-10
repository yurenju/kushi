import { LINE_CLASS } from "./render.ts";

/** Where a caret is drawn, in client coordinates. */
export type CaretRect = { readonly left: number; readonly top: number; readonly height: number };

/**
 * The drawn caret: 2px wide and blinking at `duration-blink`, which the
 * native caret cannot do. While editing, the native caret stays in place but
 * transparent, so the IME still positions its candidate window from it.
 */
export type Caret = {
  /** Draws the caret at `rect` and restarts the blink, or hides it. */
  readonly update: (rect: CaretRect | undefined) => void;
  readonly destroy: () => void;
};

export const CARET_CLASS = "kushi-caret";

export const createCaret = (container: HTMLElement): Caret => {
  const element = document.createElement("div");
  element.className = CARET_CLASS;
  element.setAttribute("aria-hidden", "true");
  element.hidden = true;
  container.append(element);

  const update = (rect: CaretRect | undefined) => {
    if (rect === undefined) {
      element.hidden = true;
      return;
    }
    const origin = container.getBoundingClientRect();
    element.hidden = false;
    element.style.translate = `${rect.left - origin.left}px ${rect.top - origin.top}px`;
    element.style.blockSize = `${rect.height}px`;
    // Stay solid right after a move, then blink again from the start.
    for (const animation of element.getAnimations()) animation.currentTime = 0;
  };

  return { update, destroy: () => element.remove() };
};

/**
 * Where a caret at `node`, `offset` inside `root` is drawn. `node` must be a
 * text node or a line element of `root`.
 */
export const caretRectAt = (
  root: HTMLElement,
  node: Node,
  offset: number,
): CaretRect | undefined => {
  const range = document.createRange();
  range.setStart(node, offset);
  const rect = range.getClientRects()[0];
  if (rect !== undefined && rect.height > 0) {
    return { left: rect.left, top: rect.top, height: rect.height };
  }
  // An empty line has no text to measure: use the line itself.
  const line = (node instanceof Element ? node : node.parentElement)?.closest(`.${LINE_CLASS}`);
  if (line == null || !root.contains(line)) return undefined;
  const lineRect = line.getBoundingClientRect();
  return { left: lineRect.left, top: lineRect.top, height: lineRect.height };
};

/** Where the focused editor's collapsed DOM selection is drawn, or undefined when there is no caret. */
export const selectionCaretRect = (root: HTMLElement): CaretRect | undefined => {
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
  return caretRectAt(root, selection.focusNode, selection.focusOffset);
};
