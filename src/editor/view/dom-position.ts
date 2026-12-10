import { panic } from "../../lib/result/index.ts";
import type { Position, Selection } from "../core/index.ts";

/**
 * Elements marked with this attribute draw something that is not in the raw
 * text (for example a heading's hanging level marker). Their text never
 * counts toward a column.
 */
export const DECORATION_ATTRIBUTE = "data-kushi-decoration";

/**
 * Elements marked with this attribute hold raw text drawn outside the line's
 * text flow (for example a heading's `#`s, hanging left of the margin). A
 * caret at their end is placed at the start of the text that follows, so an
 * IME composes there and not in the hanging text.
 */
export const HANGING_ATTRIBUTE = "data-kushi-hanging";

const isHanging = (text: Text): boolean =>
  text.parentElement?.closest(`[${HANGING_ATTRIBUTE}]`) != null;

/** The text nodes of a line element that hold raw text, in order. */
const textNodesOf = (lineElement: Element): Text[] => {
  const nodes: Text[] = [];
  const walker = document.createTreeWalker(lineElement, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      node.parentElement?.closest(`[${DECORATION_ATTRIBUTE}]`) == null
        ? NodeFilter.FILTER_ACCEPT
        : NodeFilter.FILTER_REJECT,
  });
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if (node instanceof Text) nodes.push(node);
  }
  return nodes;
};

/** The line element that `node` is in, as a direct child of `root`. */
const lineElementOf = (root: HTMLElement, node: Node): Element | undefined => {
  let current: Node | null = node;
  while (current !== null && current.parentNode !== root) current = current.parentNode;
  return current instanceof Element ? current : undefined;
};

const lineCountOf = (root: HTMLElement): number => root.children.length;

/**
 * Converts a DOM position inside the editor into a model position. Returns
 * undefined for a position outside the editor.
 */
export const positionFromDom = (
  root: HTMLElement,
  node: Node,
  offset: number,
): Position | undefined => {
  if (node === root) {
    if (offset < lineCountOf(root)) return { line: offset, column: 0 };
    const last = root.lastElementChild ?? panic("the editor has no lines");
    return { line: lineCountOf(root) - 1, column: lengthOf(last) };
  }
  if (!root.contains(node)) return undefined;
  const lineElement = lineElementOf(root, node) ?? panic("a node in the editor is outside a line");
  const line = Array.prototype.indexOf.call(root.children, lineElement);
  const point = document.createRange();
  point.setStart(node, offset);
  let column = 0;
  for (const text of textNodesOf(lineElement)) {
    if (text === node) return { line, column: column + offset };
    // Count every text node that ends at or before the point.
    if (point.comparePoint(text, text.length) <= 0) column += text.length;
  }
  return { line, column };
};

const lengthOf = (lineElement: Element): number =>
  textNodesOf(lineElement).reduce((sum, text) => sum + text.length, 0);

/** The raw text a line element holds, leaving out decorations. */
export const lineTextOf = (lineElement: Element): string =>
  textNodesOf(lineElement)
    .map((text) => text.data)
    .join("");

/** The DOM point for a model position. Panics on a position the DOM does not have. */
export const domFromPosition = (
  root: HTMLElement,
  position: Position,
): { node: Node; offset: number } => {
  const lineElement =
    root.children[position.line] ?? panic(`the editor has no line ${position.line}`);
  let remaining = position.column;
  const texts = textNodesOf(lineElement);
  for (const [index, text] of texts.entries()) {
    // Right after hanging text, the caret belongs to the text that follows it.
    const skip = remaining === text.length && index < texts.length - 1 && isHanging(text);
    if (remaining <= text.length && !skip) {
      return { node: text, offset: remaining };
    }
    remaining -= text.length;
  }
  if (texts.length === 0 && position.column === 0) return { node: lineElement, offset: 0 };
  return panic(`column ${position.column} is past the end of line ${position.line}`);
};

/** The editor's selection as the DOM has it, or undefined when it is outside the editor. */
export const readDomSelection = (root: HTMLElement): Selection | undefined => {
  const selection = document.getSelection();
  if (selection === null || selection.anchorNode === null || selection.focusNode === null) {
    return undefined;
  }
  const anchor = positionFromDom(root, selection.anchorNode, selection.anchorOffset);
  const focus = positionFromDom(root, selection.focusNode, selection.focusOffset);
  return anchor === undefined || focus === undefined ? undefined : { anchor, focus };
};

/** Makes the DOM selection match the model's. */
export const writeDomSelection = (root: HTMLElement, selection: Selection): void => {
  const anchor = domFromPosition(root, selection.anchor);
  const focus = domFromPosition(root, selection.focus);
  document.getSelection()?.setBaseAndExtent(anchor.node, anchor.offset, focus.node, focus.offset);
};
