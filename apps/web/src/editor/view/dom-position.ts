import { panic } from "@kushi/core/lib/result/index.ts";
import { boundaries, type Position, type Selection } from "@kushi/core/editor/core/index.ts";

/**
 * Elements marked with this attribute hold raw text drawn outside the line's
 * text flow (for example a heading's `#`s, hanging left of the margin). A
 * caret at their end is placed at the start of the text that follows, so an
 * IME composes there and not in the hanging text.
 */
export const HANGING_ATTRIBUTE = "data-kushi-hanging";

/** Holds a callout's raw `[!type]`, shown only while its title line shows its source. */
export const CALLOUT_MARK_CLASS = "kushi-callout-mark";

/**
 * Set on a quote's `>` that a callout around the line stands in for: hidden,
 * keeping its place, until the line shows its callout source.
 */
export const CALLOUT_QUOTE_ATTRIBUTE = "data-callout-quote";

/**
 * The image area (see render.ts): not editable, and no text in it is the
 * note's.
 */
export const FIGURES_CLASS = "kushi-figures";

/** Draws a whole table, or its source: a scroller for its lines, and the button that switches. */
export const TABLE_CLASS = "kushi-table";

/** Inside a table: scrolls it sideways. */
export const TABLE_SCROLL_CLASS = "kushi-table-scroll";

/** Set on a table switched to its source: its lines are drawn as written. */
export const TABLE_SOURCE_ATTRIBUTE = "data-source";

/**
 * Draws one cell of a table's row. `data-from` and `data-to` are where its
 * text is in the line, or, with `data-beyond`, it is that one of the cells
 * the row does not have written (see `Position.beyond`).
 */
export const CELL_CLASS = "kushi-cell";

/** Holds what is around the text of a cell, its `|`s and the spaces beside them: never drawn. */
export const CELL_MARK_CLASS = "kushi-cell-mark";

/** Holds the `\` of a `\|` in a cell: never drawn. */
export const CELL_ESCAPE_CLASS = "kushi-cell-escape";

/** Holds a `<br>` in a cell: its source, never drawn, and the line break it is drawn as. */
export const CELL_BREAK_CLASS = "kushi-cell-break";

/**
 * Draws another note where it is embedded (嵌入, note-embeds.ts): around the
 * line that embeds it, which its title is drawn over, and what is shown of it.
 */
export const NOTE_EMBED_CLASS = "kushi-note-embed";

/** In a `NOTE_EMBED_CLASS`: the lines of the other note. None of them, nor anything in them, is this note's. */
export const NOTE_EMBED_CONTENT_CLASS = "kushi-note-embed-content";

/** The elements of the note `root` draws that match `selector`, in order: not those of a note embedded in it. */
export const ownElements = (root: HTMLElement, selector: string): HTMLElement[] => {
  const all = Array.from(root.querySelectorAll<HTMLElement>(selector));
  const embedded = root.getElementsByClassName(NOTE_EMBED_CONTENT_CLASS);
  if (embedded.length === 0) return all;
  const others = new Set<Element>();
  for (const content of embedded) {
    for (const element of content.querySelectorAll(selector)) others.add(element);
  }
  return others.size === 0 ? all : all.filter((element) => !others.has(element));
};

/** The embed of the note `root` draws whose other note `node` is in, if it is in one. */
export const embedAround = (root: HTMLElement, node: Node): HTMLElement | undefined => {
  const content = (node instanceof Element ? node : node.parentElement)?.closest(
    `.${NOTE_EMBED_CONTENT_CLASS}`,
  );
  if (content == null || content.contains(root) || !root.contains(content)) return undefined;
  return content.closest<HTMLElement>(`.${NOTE_EMBED_CLASS}`) ?? undefined;
};

/** The embed `target` is on, what is drawn of the other note or the fill around it, but not the line that embeds it. */
export const embedPressed = (root: HTMLElement, target: Node): HTMLElement | undefined =>
  target instanceof HTMLElement && target.classList.contains(NOTE_EMBED_CLASS)
    ? target
    : embedAround(root, target);

/** Every element that draws one line of the note has this class. */
export const LINE_CLASS = "kushi-line";

/**
 * The elements that draw each line, in order. Most are children of `root`,
 * but a code block's lines are inside the element that draws the block, and
 * the line of an embedded note is inside the element that draws that.
 */
export const lineElementsOf = (root: HTMLElement): HTMLElement[] =>
  ownElements(root, `.${LINE_CLASS}`);

/**
 * Whether a folded callout, heading or list item hides `element`.
 * `checkVisibility` alone says that an element hidden until it is found is
 * seen, and only what is in it is not.
 */
export const isFoldedAway = (element: Element): boolean =>
  !element.checkVisibility() || element.closest("[hidden]") !== null;

/** Whether `node` is in hanging text (see `HANGING_ATTRIBUTE`). */
export const isHanging = (node: Node): boolean =>
  (node instanceof Element ? node : node.parentElement)?.closest(`[${HANGING_ATTRIBUTE}]`) != null;

/**
 * The text nodes of a line element, in order. They hold exactly the line's
 * raw text: what the editor draws that is not raw text (such as a task's
 * box) is generated content, not text nodes.
 */
export const textNodesOf = (lineElement: Element): Text[] => {
  const nodes: Text[] = [];
  const walker = document.createTreeWalker(
    lineElement,
    NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
    (node) =>
      node instanceof Text
        ? NodeFilter.FILTER_ACCEPT
        : node instanceof Element && node.classList.contains(FIGURES_CLASS)
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_SKIP,
  );
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if (node instanceof Text) nodes.push(node);
  }
  return nodes;
};

/** The line element that `node` is in, if it is in one. */
const lineElementOf = (node: Node): HTMLElement | null =>
  (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>(`.${LINE_CLASS}`) ??
  null;

/** The cells of a line drawn as a table's row, in order; none for any other line. */
const cellElementsOf = (lineElement: Element): HTMLElement[] =>
  Array.from(lineElement.querySelectorAll<HTMLElement>(`:scope > .${CELL_CLASS}`));

/** Whether a line is a table's delimiter row, which is not drawn while the table is. */
const isDelimiterRow = (lineElement: HTMLElement): boolean =>
  lineElement.dataset["kind"] === "table-row" && lineElement.dataset["part"] === "delimiter";

/** The columns a cell's text is at, and which cell it is if the row does not have it written. */
const contentOf = (cell: HTMLElement) => {
  const { from, to, beyond } = cell.dataset;
  return { from: Number(from), to: Number(to), ...(beyond && { beyond: Number(beyond) }) };
};

/** The place at `column` of `line` in `cell`. */
const inCell = (cell: HTMLElement, line: number, column: number): Position => {
  const { from, to, ...place } = contentOf(cell);
  return { line, column: Math.min(Math.max(column, from), to), ...place };
};

/** The cell that draws the place at `column` of a row, one with `cells`. */
const cellFor = (
  cells: readonly HTMLElement[],
  { column, beyond }: Position,
): HTMLElement | undefined => {
  const contents = cells.map((cell) => ({ cell, ...contentOf(cell) }));
  const written = contents.filter((content) => content.beyond === undefined);
  const found =
    (beyond === undefined ? undefined : contents.find((content) => content.beyond === beyond)) ??
    written.find(({ to }) => column <= to) ??
    written.at(-1) ??
    contents[0];
  return found?.cell;
};

/** The start of the line `lineElement` draws, or its end: in a table's row, where its first or last cell's text does. */
const lineEdge = (lineElement: HTMLElement, line: number, edge: "start" | "end"): Position => {
  const column = edge === "start" ? 0 : lengthOf(lineElement);
  const cell = cellElementsOf(lineElement).at(edge === "start" ? 0 : -1);
  return cell === undefined ? { line, column } : inCell(cell, line, column);
};

/**
 * The place for a DOM point in a row. A `<br>` and a `\|` are each one
 * thing, which a point in it is before.
 */
const positionInRow = (
  lineElement: HTMLElement,
  line: number,
  node: Node,
  offset: number,
  column: number,
): Position => {
  const cells = cellElementsOf(lineElement);
  const cell = cells.find((element) => element.contains(node));
  if (cell === undefined) {
    const next = cells[offset];
    return next === undefined
      ? lineEdge(lineElement, line, "end")
      : inCell(next, line, contentOf(next).from);
  }
  if ((node instanceof Element ? node : node.parentElement)?.closest(`.${FIGURES_CLASS}`)) {
    return inCell(cell, line, contentOf(cell).to);
  }
  const parent = node instanceof Element ? node : node.parentElement;
  const around = parent?.closest(`.${CELL_BREAK_CLASS}`);
  const whole = drawnTextsOf(lineElement).find((text) =>
    text.whole === "break"
      ? around?.contains(text.node) === true && !(node === around && offset > 1)
      : text.whole === "escape" && column === text.to,
  );
  return inCell(cell, line, whole?.from ?? column);
};

/**
 * Converts a DOM position inside the editor into a model position. Returns
 * undefined for a position outside the editor.
 */
export const positionFromDom = (
  root: HTMLElement,
  node: Node,
  offset: number,
): Position | undefined => {
  if (node !== root && !root.contains(node)) return undefined;
  const lines = lineElementsOf(root);
  const embed =
    embedAround(root, node) ??
    (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>(
      `.${NOTE_EMBED_CLASS}`,
    );
  const embedding = embed?.querySelector<HTMLElement>(`:scope > .${LINE_CLASS}`);
  if (embedding != null && root.contains(embedding) && !embedding.contains(node)) {
    // Beside the line that embeds a note, in what is drawn of that.
    const isBefore = node === embed && offset === 0;
    return lineEdge(embedding, lines.indexOf(embedding), isBefore ? "start" : "end");
  }
  const point = document.createRange();
  point.setStart(node, offset);
  const lineElement = lineElementOf(node);
  if (lineElement === null) {
    // Between lines, as in the root or a code block: the start of the next
    // line, or the end of the last one.
    const line = lines.findIndex(
      (element) => point.comparePoint(element, 0) >= 0 && !isDelimiterRow(element),
    );
    // After a table's last row, but still in the table, is the end of that row.
    const table = (node instanceof Element ? node : node.parentElement)?.closest(`.${TABLE_CLASS}`);
    const next = lines[line];
    if (next !== undefined && (table == null || table.contains(next))) {
      return lineEdge(next, line, "start");
    }
    const last = lines.findLastIndex(
      (element) => !isDelimiterRow(element) && (table == null || table.contains(element)),
    );
    return lineEdge(lines[last] ?? panic("the editor has no lines"), last, "end");
  }
  const line = lines.indexOf(lineElement);
  let column = 0;
  for (const text of textNodesOf(lineElement)) {
    if (text === node) {
      column += offset;
      break;
    }
    // Count every text node that ends at or before the point.
    if (point.comparePoint(text, text.length) <= 0) column += text.length;
  }
  if (isDelimiterRow(lineElement)) {
    const header = lines[line - 1];
    return header === undefined ? { line, column } : lineEdge(header, line - 1, "end");
  }
  return cellElementsOf(lineElement).length === 0
    ? { line, column }
    : positionInRow(lineElement, line, node, offset, column);
};

const lengthOf = (lineElement: Element): number =>
  textNodesOf(lineElement).reduce((sum, text) => sum + text.length, 0);

/** The raw text a line element holds. */
export const lineTextOf = (lineElement: Element): string =>
  textNodesOf(lineElement)
    .map((text) => text.data)
    .join("");

/**
 * The raw text of a line an IME composed in at `start`, `was` being its text
 * before. In a table's row only the text of the cell it was in is read: the
 * browser tidies the spaces beside text it takes away, those of the hidden
 * `|`s too. What it composed before a `<br>` may be in the element of that.
 */
export const composedTextOf = (lineElement: HTMLElement, start: Position, was: string): string => {
  const whole = lineTextOf(lineElement);
  const cell = cellFor(cellElementsOf(lineElement), start);
  if (cell === undefined) return whole;
  const pieces: string[] = [];
  for (const { node, around, whole: kind } of drawnTextsOf(lineElement)) {
    if (around || !cell.contains(node)) continue;
    const isStray = kind === "break" && node.parentElement?.closest(`.${CELL_MARK_CLASS}`) == null;
    pieces.splice(isStray ? -1 : pieces.length, 0, node.data);
  }
  const { from, to } = contentOf(cell);
  const text = pieces.join("");
  // Composed among the marks after all, it is not to be lost.
  if (text === was.slice(from, to) && whole.length > was.length) return whole;
  return was.slice(0, from) + text + was.slice(to);
};

/** The DOM point right before `node`. */
const pointBefore = (node: ChildNode): { node: Node; offset: number } => {
  const parent = node.parentNode ?? panic("a node drawn has no parent");
  return { node: parent, offset: Array.from(parent.childNodes).indexOf(node) };
};

/** The DOM point for a place in `cell` of the row `lineElement`, always one where text can be composed. */
const domInCell = (
  lineElement: Element,
  cell: HTMLElement,
  { column: wanted }: Position,
): { node: Node; offset: number } => {
  const { from, to } = contentOf(cell);
  const column = Math.min(Math.max(wanted, from), to);
  for (const text of drawnTextsOf(lineElement)) {
    if (!cell.contains(text.node) || text.around) continue;
    if (text.whole === undefined && text.from <= column && column <= text.to) {
      return { node: text.node, offset: column - text.from };
    }
    if (text.whole === "break" && column === text.from) {
      const element = text.node.parentElement?.closest(`.${CELL_BREAK_CLASS}`);
      if (element != null) return pointBefore(element);
    }
    // Before a `\|` with nothing before it: at the start of the text its `|` is in.
    if (text.whole === "escape" && column === text.from) {
      return domInCell(lineElement, cell, { line: 0, column: text.to });
    }
  }
  // An empty cell, or one that ends in a line break, ends in a <br> of its own.
  const end = cell.querySelector<HTMLBRElement>(":scope > br");
  return end === null ? { node: cell, offset: 0 } : pointBefore(end);
};

/** The `<br>` a line that ends in hanging text, or has no text, ends in; only what is drawn after its text comes later. */
export const lineBreakOf = (lineElement: Element): HTMLBRElement | undefined =>
  lineElement.querySelector<HTMLBRElement>(":scope > br") ?? undefined;

/** The DOM point for a model position. Panics on a position the DOM does not have. */
export const domFromPosition = (
  root: HTMLElement,
  position: Position,
): { node: Node; offset: number } => {
  const lineElement =
    lineElementsOf(root)[position.line] ?? panic(`the editor has no line ${position.line}`);
  const cells = cellElementsOf(lineElement);
  const cell = cellFor(cells, position);
  if (cell !== undefined) return domInCell(lineElement, cell, position);
  let remaining = position.column;
  const texts = textNodesOf(lineElement);
  // A line that ends in hanging text ends in a <br> (see render.ts): the
  // caret at its end goes before the <br>, in the line's flow.
  const br = lineBreakOf(lineElement);
  for (const [index, text] of texts.entries()) {
    // Right after hanging text, the caret belongs to what follows it.
    const followed = index < texts.length - 1 || br !== undefined;
    const skip = remaining === text.length && followed && isHanging(text);
    if (remaining <= text.length && !skip) {
      return { node: text, offset: remaining };
    }
    remaining -= text.length;
  }
  if (remaining === 0 && br !== undefined) {
    return pointBefore(br);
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

/** Whether the DOM selection is exactly the one `writeDomSelection` makes for `selection`. */
export const hasDomSelection = (root: HTMLElement, selection: Selection): boolean => {
  const dom = document.getSelection();
  const anchor = domFromPosition(root, selection.anchor);
  const focus = domFromPosition(root, selection.focus);
  return (
    dom !== null &&
    dom.anchorNode === anchor.node &&
    dom.anchorOffset === anchor.offset &&
    dom.focusNode === focus.node &&
    dom.focusOffset === focus.offset
  );
};

/** One text node of a line: the columns it holds, and how it is drawn. */
type DrawnText = {
  readonly node: Text;
  readonly from: number;
  readonly to: number;
  /** False for the source of a collapsed link or inline style, which takes no room. */
  readonly shown: boolean;
  /** Drawn outside the line's text flow (see `HANGING_ATTRIBUTE`). */
  readonly hanging: boolean;
  /** A callout's `[!type]`: a caret beside it belongs to the title after it. */
  readonly calloutMark: boolean;
  /** In a table's row: what is around a cell's text. */
  readonly around: boolean;
  /** In a cell: the source of a `<br>`, drawn as a line break, or the `\` of a `\|`. */
  readonly whole: "break" | "escape" | undefined;
};

const drawnTextsOf = (lineElement: Element): DrawnText[] => {
  let at = 0;
  return textNodesOf(lineElement).map((node) => {
    const from = at;
    at += node.length;
    const shown = node.parentElement?.checkVisibility() === true;
    const isIn = (className: string) => node.parentElement?.closest(`.${className}`) != null;
    const calloutMark = isIn(CALLOUT_MARK_CLASS);
    const whole = isIn(CELL_BREAK_CLASS) ? "break" : isIn(CELL_ESCAPE_CLASS) ? "escape" : undefined;
    const around = whole === undefined && isIn(CELL_MARK_CLASS);
    return { node, from, to: at, shown, hanging: isHanging(node), calloutMark, around, whole };
  });
};

/** The texts drawn on the line of `position`, or, in a table's row, those of the cell it is in. */
const drawnTextsAt = (root: HTMLElement, position: Position): DrawnText[] => {
  const { line } = position;
  const lineElement = lineElementsOf(root)[line] ?? panic(`the editor has no line ${line}`);
  const cell = cellFor(cellElementsOf(lineElement), position);
  const texts = drawnTextsOf(lineElement);
  return cell === undefined
    ? texts
    : texts.filter(({ node, around }) => !around && cell.contains(node));
};

/**
 * Whether `position` is in collapsed source or right at its edge. There the
 * browser draws several columns at one place and picks one of them itself,
 * so a caret move that ends here has to be the editor's.
 */
export const touchesHiddenSource = (root: HTMLElement, position: Position): boolean =>
  drawnTextsAt(root, position).some(
    ({ shown, from, to }) => !shown && from <= position.column && position.column <= to,
  );

/** Whether a text takes no room for being collapsed, rather than drawn as something else. */
const isCollapsedSource = ({ shown, whole }: DrawnText): boolean => !shown && whole === undefined;

/**
 * `position`, moved out over collapsed source that is all there is between
 * it and the end of the line, or the start of the line's text. The browser
 * puts a caret at the end of a line that ends in bold before the hidden
 * `**`; what is typed at the end of a line belongs after them. At the start
 * of a callout's title it stays after the hidden `[!type]`: what is typed
 * before that would leave no callout.
 */
export const outsideHiddenSource = (root: HTMLElement, position: Position): Position => {
  const { line, column } = position;
  // Folded away, nothing of the line is drawn, so it has no ends on screen.
  const lineElement = lineElementsOf(root)[line];
  if (lineElement === undefined || isFoldedAway(lineElement)) return position;
  const texts = drawnTextsAt(root, position);
  const after = texts.filter((text) => text.to > column);
  if (after.length > 0 && after.every(isCollapsedSource)) {
    return { ...position, column: after.at(-1)?.to ?? column };
  }
  const before = texts.filter((text) => text.from < column);
  const hidden = before.filter((text) => isCollapsedSource(text) && !text.calloutMark);
  if (hidden.length > 0 && before.every((text) => isCollapsedSource(text) || text.hanging)) {
    return { ...position, column: hidden[0]?.from ?? column };
  }
  return position;
};

/**
 * The start of the line's text, for a caret at `position` in the source a
 * callout hides before it (its `>`s and, on a title line, its `[!type]`) or
 * at that source's end. A caret the browser puts there came for the text.
 * Undefined for a caret anywhere else, or when the line shows its source.
 */
export const afterHiddenCalloutSource = (
  root: HTMLElement,
  position: Position,
): Position | undefined => {
  const texts = drawnTextsAt(root, position);
  const isHiddenQuote = ({ node }: DrawnText): boolean =>
    node.parentElement?.matches(`[${CALLOUT_QUOTE_ATTRIBUTE}]`) === true &&
    !node.parentElement.checkVisibility({ visibilityProperty: true });
  const first = texts.find(isHiddenQuote);
  const last = texts.findLastIndex(isHiddenQuote);
  if (first === undefined || position.column < first.from) return undefined;
  let end = texts[last]?.to ?? 0;
  for (const text of texts.slice(last + 1)) {
    // The `>`s of a plain quote inside the callout, which show, come before the text too.
    const isQuoteMark = text.node.parentElement?.hasAttribute("data-hang-level") === true;
    if (!text.calloutMark && !isQuoteMark) break;
    end = text.to;
  }
  return position.column <= end ? { ...position, column: end } : undefined;
};

/**
 * The range from `start` to `end` without the collapsed source at its ends.
 * Next to it, a browser may start or end a word it deletes on the far side,
 * which would break up a pair of marks nobody sees.
 */
export const withoutHiddenEnds = (
  root: HTMLElement,
  start: Position,
  end: Position,
): { start: Position; end: Position } => {
  let from = start.column;
  for (const text of drawnTextsAt(root, start)) {
    if (isCollapsedSource(text) && text.from <= from && from < text.to) from = text.to;
  }
  let to = end.column;
  for (const text of drawnTextsAt(root, end).toReversed()) {
    if (isCollapsedSource(text) && text.from < to && to <= text.to) to = text.from;
  }
  // Nothing but hidden source: leave the range as the browser gave it.
  if (start.line === end.line && from >= to) return { start, end };
  return { start: { ...start, column: from }, end: { ...end, column: to } };
};

/**
 * The box of the character after `position`, or before it at the end of the
 * line, passing over collapsed source, which has no box. A collapsed range
 * at a soft wrap could be drawn at the end of one row or the start of the
 * next; a character is drawn on exactly one row.
 */
export const characterBox = (root: HTMLElement, position: Position): DOMRect => {
  const lineElement =
    lineElementsOf(root)[position.line] ?? panic(`the editor has no line ${position.line}`);
  const shown = drawnTextsAt(root, position).filter((text) => text.shown && text.to > text.from);
  const text = shown.find(({ to }) => to > position.column) ?? shown.at(-1);
  if (text === undefined) return lineElement.getBoundingClientRect();
  const offset = Math.min(Math.max(position.column - text.from, 0), text.node.length - 1);
  const character = document.createRange();
  character.setStart(text.node, offset);
  character.setEnd(text.node, offset + 1);
  return character.getBoundingClientRect();
};

/**
 * Whether two positions in the same line are drawn on the same visual row.
 * A position at a soft wrap counts as the start of the row after it, where
 * the browser draws the caret after Home.
 */
export const onSameRow = (root: HTMLElement, a: Position, b: Position): boolean => {
  const first = characterBox(root, a);
  const second = characterBox(root, b);
  return Math.abs(first.top - second.top) < Math.max(first.height, second.height) / 2;
};

/**
 * Where a caret at `position` is drawn, as a box with no width: at the left
 * of the character after it, or at the right of the one before it where a
 * line break or nothing follows. At a soft wrap it is on the row after it,
 * as `characterBox` has it. With `cell`, the box of the cell it is in.
 */
export const caretBox = (root: HTMLElement, position: Position, of?: "cell"): DOMRect => {
  if (of === "cell") {
    const { node } = domFromPosition(root, position);
    const parent = node instanceof Element ? node : node.parentElement;
    const cell = parent?.closest(`.${CELL_CLASS}`) ?? panic("no cell is at the position");
    return cell.getBoundingClientRect();
  }
  return caretBoxAmong(drawnTextsAt(root, position), root, position);
};

/** `caretBox` for each of `positions`, all on one line and, in a table's row, in one cell. */
export const caretBoxes = (root: HTMLElement, positions: readonly Position[]): DOMRect[] => {
  const [first] = positions;
  if (first === undefined) return [];
  const texts = drawnTextsAt(root, first);
  return positions.map((position) => caretBoxAmong(texts, root, position));
};

const caretBoxAmong = (
  texts: readonly DrawnText[],
  root: HTMLElement,
  position: Position,
): DOMRect => {
  const { column } = position;
  const after = texts.find((text) => text.to > column && (text.shown || text.whole === "break"));
  const before = texts.findLast(
    (text) => text.from < column && (text.shown || text.whole !== undefined),
  );
  const range = document.createRange();
  if (after !== undefined && after.whole === undefined) {
    const at = Math.max(column - after.from, 0);
    range.setStart(after.node, at);
    range.setEnd(after.node, at + 1);
    const { left, top, height } = range.getBoundingClientRect();
    return new DOMRect(left, top, 0, height);
  }
  if (before !== undefined && before.whole === undefined) {
    const at = Math.min(column - before.from, before.node.length);
    range.setStart(before.node, at - 1);
    range.setEnd(before.node, at);
    const { right, top, height } = range.getBoundingClientRect();
    return new DOMRect(right, top, 0, height);
  }
  // Nothing but a line break: its own box, or the line's.
  const { node, offset } = domFromPosition(root, position);
  const parent = node instanceof Element ? node : node.parentElement;
  const next = node instanceof Element ? node.childNodes[offset] : undefined;
  const lineBreak =
    next instanceof Element ? (next.matches("br") ? next : next.querySelector("br")) : null;
  const box = (lineBreak ?? parent)?.getBoundingClientRect() ?? panic("the position is not drawn");
  return new DOMRect(box.left, box.top, 0, box.height);
};

/** The columns of line `line` the caret can be seen at: between its characters, but for collapsed source. */
export const graphemeStops = (root: HTMLElement, line: number): number[] => {
  const texts = drawnTextsAt(root, { line, column: 0 });
  const text = texts.map(({ node }) => node.data).join("");
  return boundaries(text).filter(
    (column) => !texts.some(({ shown, from, to }) => !shown && from < column && column < to),
  );
};
