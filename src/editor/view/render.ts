import { panic, unreachable } from "../../lib/result/index.ts";
import {
  type BlockLine,
  describeLine,
  headingMarkEnd,
  type NoteText,
  type InlineStyle,
  isCollapsed,
  type LineChange,
  lineText,
  scanBlocks,
  type Selection,
  type Span,
} from "../core/index.ts";
import { HANGING_ATTRIBUTE, LINE_CLASS, lineElementsOf } from "./dom-position.ts";

export { LINE_CLASS } from "./dom-position.ts";

/**
 * Draws a whole code block, so its lines share one background and scroll
 * sideways together. Holds the scroller with the line elements, and the
 * copy button.
 */
const CODE_BLOCK_CLASS = "kushi-code-block";

/** Inside a code block: scrolls its line elements, and holds nothing else. */
const CODE_SCROLL_CLASS = "kushi-code-scroll";

/** A code block's copy button, which the editor listens for. */
export const CODE_COPY_CLASS = "kushi-code-copy";

/** Holds a heading's raw `#`s, drawn hanging left of the margin (see editor.css). */
export const HEADING_MARK_CLASS = "kushi-heading-mark";

/**
 * Set on a heading's line element while the caret is at its start: the raw
 * `#`s show instead of the level marker.
 */
const SOURCE_ATTRIBUTE = "data-show-source";

/** Holds an inline delimiter (`**`, `*`, `` ` ``), always drawn faint. */
const MARK_CLASS = "kushi-mark";

/** Holds a whole code span, backticks included, so it gets one background. */
const CODE_CLASS = "kushi-code";

const STYLE_CLASSES: Readonly<Record<Exclude<InlineStyle, "code">, string>> = {
  strong: "kushi-strong",
  em: "kushi-em",
};

const styleClasses = (span: Span): string[] =>
  span.styles.flatMap((style) => (style === "code" ? [] : [STYLE_CLASSES[style]]));

/** `raw` in a span element with `classes`, or a bare text node when there are none. */
const wrap = (raw: string, classes: readonly string[]): Node => {
  if (classes.length === 0) return document.createTextNode(raw);
  const element = document.createElement("span");
  element.className = classes.join(" ");
  element.append(raw);
  return element;
};

/**
 * Draws one span of a line. Inside a code span, the strong and em styles
 * are on the code element around it, so they are left off here.
 */
const renderSpan = (text: string, span: Span, inCode: boolean): Node => {
  const raw = text.slice(span.from, span.to);
  const classes = inCode ? [] : styleClasses(span);
  switch (span.role) {
    case "text":
      return wrap(raw, classes);
    case "mark":
      return wrap(raw, [...classes, MARK_CLASS]);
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
 * Draws a line's spans. Consecutive code spans (backticks and content) go
 * into one code element; two code spans are never adjacent, since a
 * backtick run cannot both close one and open the next.
 */
const renderSpans = (text: string, spans: readonly Span[]): Node[] => {
  const nodes: Node[] = [];
  let code: HTMLElement | undefined;
  for (const span of spans) {
    if (!span.styles.includes("code")) {
      code = undefined;
      nodes.push(renderSpan(text, span, false));
      continue;
    }
    if (code === undefined) {
      code = document.createElement("span");
      code.className = [CODE_CLASS, ...styleClasses(span)].join(" ");
      nodes.push(code);
    }
    code.append(renderSpan(text, span, true));
  }
  return nodes;
};

/**
 * Draws one line of raw text, in `block` if it is in one, as an element. Its
 * text content is exactly the line's raw text; an empty line holds a `<br>`
 * so the caret can sit on it.
 */
const renderLine = (text: string, block: BlockLine | undefined): HTMLElement => {
  const description = describeLine(text, block);
  const element = document.createElement("div");
  element.className = LINE_CLASS;
  element.dataset["kind"] = description.kind;
  if (description.kind === "heading") element.dataset["level"] = String(description.level);
  if (description.kind === "code-block") element.dataset["part"] = description.part;
  if (text === "") {
    element.append(document.createElement("br"));
  } else {
    element.append(...renderSpans(text, description.spans));
  }
  return element;
};

/** Which block a line element was drawn in, as `blockKey` names it. */
const drawnBlockKey = (element: HTMLElement): string => {
  const { kind, part } = element.dataset;
  return part === undefined ? "" : `${kind}:${part}`;
};

/** Names a line's place in a block; lines drawn for the same key can be kept. */
const blockKey = (block: BlockLine | undefined): string =>
  block === undefined ? "" : `${block.block}:${block.part}`;

/** Draws every line of the note into `root`. */
export const renderNote = (root: HTMLElement, note: NoteText): void => {
  const blocks = scanBlocks(note);
  root.replaceChildren();
  placeLines(
    root,
    note.lines.map((line, index) => renderLine(line.text, blocks[index])),
  );
};

/**
 * Redraws the lines an edit touched, and the lines whose place in a block it
 * changed (typing a closing ``` redraws the lines it encloses). Every other
 * line element stays as it is.
 */
export const renderChange = (root: HTMLElement, note: NoteText, change: LineChange): void => {
  const { from, removed, inserted } = change;
  if (removed === 0 && inserted === 0) return;
  const old = lineElementsOf(root);
  const shift = inserted - removed;
  if (old.length + shift !== note.lines.length) {
    panic(`the editor draws ${old.length} lines; an edit replaced ${from}+${removed}`);
  }
  const blocks = scanBlocks(note);
  const lines = note.lines.map((line, index) => {
    const kept = index < from ? old[index] : index >= from + inserted ? old[index - shift] : undefined;
    return kept !== undefined && drawnBlockKey(kept) === blockKey(blocks[index])
      ? kept
      : renderLine(line.text, blocks[index]);
  });
  placeLines(root, lines);
};

/**
 * Makes `root` draw `lines` in order: each code block's lines, from its
 * opening to its closing line, inside one block element, and every other
 * line directly in `root`. Elements already in place are not moved, so the
 * browser lays out again only what changed.
 */
const placeLines = (root: HTMLElement, lines: readonly HTMLElement[]): void => {
  const items: HTMLElement[] = [];
  const reused = new Set<Element>();
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index] ?? panic(`no line ${index}`);
    if (line.dataset["kind"] !== "code-block" || line.dataset["part"] !== "open") {
      items.push(line);
      continue;
    }
    const close = lines.findIndex((other, at) => at > index && other.dataset["part"] === "close");
    if (close === -1) panic(`the code block opening at line ${index} has no closing line`);
    const blockLines = lines.slice(index, close + 1);
    // Keep the block element one of these lines is already in, if any.
    const existing = blockLines
      .map((element) => element.closest<HTMLElement>(`.${CODE_BLOCK_CLASS}`))
      .find((element) => element !== null && !reused.has(element));
    const block = existing ?? createCodeBlock();
    reused.add(block);
    const scroller =
      block.querySelector<HTMLElement>(`.${CODE_SCROLL_CLASS}`) ?? panic("a code block has no scroller");
    placeChildren(scroller, blockLines);
    items.push(block);
    index = close;
  }
  placeChildren(root, items);
};

/** An empty code block element: a scroller for its lines and the copy button. */
const createCodeBlock = (): HTMLElement => {
  const block = document.createElement("div");
  block.className = CODE_BLOCK_CLASS;
  const scroller = document.createElement("div");
  scroller.className = CODE_SCROLL_CLASS;
  const copy = document.createElement("button");
  copy.type = "button";
  copy.className = CODE_COPY_CLASS;
  copy.contentEditable = "false";
  copy.append("複製");
  block.append(scroller, copy);
  return block;
};

/**
 * Makes `parent`'s children exactly `children`, in order, moving only the
 * ones not already where they belong.
 */
const placeChildren = (parent: HTMLElement, children: readonly HTMLElement[]): void => {
  const wanted = new Set<Element>(children);
  for (const child of Array.from(parent.children)) if (!wanted.has(child)) child.remove();
  let cursor = parent.firstElementChild;
  for (const child of children) {
    if (child === cursor) {
      cursor = cursor.nextElementSibling;
    } else {
      parent.insertBefore(child, cursor);
    }
  }
};

/**
 * Shows the raw `#`s of the heading the caret is at the start of (anywhere
 * from column 0 to the end of its `#`s and spaces), and the level marker on
 * every other heading. Both hang outside the text, so nothing moves.
 */
export const showHeadingSource = (
  root: HTMLElement,
  note: NoteText,
  selection: Selection,
): void => {
  const target = headingStartAt(note, selection);
  const element = target === undefined ? undefined : lineElementsOf(root)[target];
  for (const shown of root.querySelectorAll(`.${LINE_CLASS}[${SOURCE_ATTRIBUTE}]`)) {
    if (shown !== element) shown.removeAttribute(SOURCE_ATTRIBUTE);
  }
  element?.setAttribute(SOURCE_ATTRIBUTE, "");
};

/** The heading line whose `#`s the caret is in or right after, if any. */
const headingStartAt = (note: NoteText, selection: Selection): number | undefined => {
  if (!isCollapsed(selection)) return undefined;
  const { line, column } = selection.focus;
  const markEnd = headingMarkEnd(lineText(note, line));
  return markEnd !== undefined && column <= markEnd ? line : undefined;
};

/**
 * Scrolls the code block the selection's focus is in sideways, just enough
 * to show it. The browser does this for the caret it moves itself, but not
 * for a selection the editor sets after an edit.
 */
export const revealFocusInCodeBlock = (root: HTMLElement): void => {
  const selection = document.getSelection();
  const focus = selection?.focusNode;
  if (selection == null || focus == null || !root.contains(focus)) return;
  const scroller = (focus instanceof Element ? focus : focus.parentElement)?.closest(
    `.${CODE_SCROLL_CLASS}`,
  );
  if (scroller == null) return;
  const point = document.createRange();
  point.setStart(focus, selection.focusOffset);
  const rect = point.getBoundingClientRect();
  const view = scroller.getBoundingClientRect();
  const padding = parseFloat(getComputedStyle(scroller).paddingInlineEnd) || 0;
  if (rect.right > view.right - padding) scroller.scrollLeft += rect.right - view.right + padding;
  else if (rect.left < view.left + padding) scroller.scrollLeft -= view.left + padding - rect.left;
};
