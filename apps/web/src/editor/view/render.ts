import { panic, unreachable } from "@kushi/core/lib/result/index.ts";
import {
  type BlockLine,
  type Callout,
  calloutOpeningAt,
  calloutsAround,
  calloutsOf,
  type CalloutType,
  type CellDescription,
  describeNoteLine,
  describeTableRow,
  type Embed,
  embedsOf,
  isListLine,
  linesShowingCalloutSource,
  linesShowingSource,
  lineText,
  type LineRange,
  type NoteText,
  type InlineStyle,
  type LineChange,
  noteContextOf,
  type NoteEmbed,
  type NoteFolds,
  orderedRange,
  type Position,
  quoteDepthOf,
  type RowPart,
  sameBlockLine,
  type Selection,
  selectionTouches,
  type Span,
  type Table,
  tableAt,
  tablesOf,
  type TextRange,
  wholeNote,
} from "@kushi/core/editor/core/index.ts";
import {
  CALLOUT_MARK_CLASS,
  CALLOUT_QUOTE_ATTRIBUTE,
  CELL_BREAK_CLASS,
  CELL_CLASS,
  CELL_ESCAPE_CLASS,
  CELL_MARK_CLASS,
  domFromPosition,
  embedAround,
  FIGURES_CLASS,
  HANGING_ATTRIBUTE,
  LINE_CLASS,
  lineElementsOf,
  NOTE_EMBED_CLASS,
  ownElements,
  TABLE_CLASS,
  TABLE_SCROLL_CLASS,
  TABLE_SOURCE_ATTRIBUTE,
} from "./dom-position.ts";
import { pinnedEndBeside } from "./table-pins.ts";
import { editorMessages } from "./editor.messages.ts";
import { t } from "../../lib/i18n/index.ts";

export { CALLOUT_MARK_CLASS, FIGURES_CLASS, LINE_CLASS } from "./dom-position.ts";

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

/**
 * Draws a whole callout, its lines and the callouts inside it, on one
 * background (see editor.css). Its `data-depth` is how many `>`s its lines
 * have at least.
 */
export const CALLOUT_CLASS = "kushi-callout";

/**
 * Set on each line of a callout the selection reaches: the title line shows
 * its raw source instead of the title, any other line its `>`.
 */
export const CALLOUT_SOURCE_ATTRIBUTE = "data-callout-source";

/** Set on a callout's title line of a type that warns: which colour and icon it has. */
export const CALLOUT_TONE_ATTRIBUTE = "data-callout-tone";

/** The callout types that warn, as Obsidian names them, by how they are drawn. Every other type looks alike. */
const CALLOUT_TONES: ReadonlyMap<string, "warn" | "danger"> = new Map([
  ["warning", "warn"],
  ["caution", "warn"],
  ["attention", "warn"],
  ["danger", "danger"],
  ["error", "danger"],
  ["failure", "danger"],
  ["fail", "danger"],
  ["missing", "danger"],
  ["bug", "danger"],
]);

/** Folds and unfolds a callout: a chevron where its title's `>` hangs. */
export const CALLOUT_TOGGLE_CLASS = "kushi-callout-toggle";

/** Set on a folded callout: only its title is drawn. */
export const FOLDED_ATTRIBUTE = "data-folded";

/** What an untitled callout is called: its type's name, the first letter in capitals. */
export const calloutTypeName = ({ type }: CalloutType): string => {
  const [first = "", ...rest] = type;
  return first.toUpperCase() + rest.join("");
};

/** Inside a table's scroller: holds its line elements, and nothing else. */
const TABLE_GRID_CLASS = "kushi-table-grid";

/** Switches a table between a table and its source. */
export const TABLE_TOGGLE_CLASS = "kushi-table-toggle";

/** Set on the table and the cell the selection's focus is in. */
export const CURRENT_ATTRIBUTE = "data-current";

/** The tables of a note as an editor draws them. */
export type TableView = {
  /** Those drawn as tables. */
  readonly shown: readonly Table[];
  /** Those switched to their source. Any in neither is drawn as other lines are. */
  readonly sources: readonly Table[];
  /** The caret, where it is in the spaces after a cell's text: those up to it are drawn. */
  readonly caret?: Position;
};

/** The tables of a note only read: all drawn as tables. */
const allTables = (note: NoteText): TableView => ({ shown: tablesOf(note), sources: [] });

/** Holds a heading's raw `#`s, drawn hanging left of the margin (see editor.css). */
export const HEADING_MARK_CLASS = "kushi-heading-mark";

/**
 * Holds a task's raw marker and box (`- [ ]`) with the indent before them.
 * Drawn as a box hanging where a list marker would (see editor.css); it is
 * also what a press on the box lands on.
 */
export const TASK_MARK_CLASS = "kushi-task-mark";

/**
 * Holds an unordered list item's raw marker (`-`, `*`, `+`) with the indent
 * before it. Drawn as a bullet hanging where the marker would (see
 * editor.css).
 */
export const BULLET_MARK_CLASS = "kushi-bullet-mark";

/**
 * Set on the line element of a heading, a task or an unordered list item
 * while the caret is at its start or the selection covers its opening mark:
 * the raw `#`s show, or the `- [ ]` or `-` instead of the box or the bullet.
 * Also on a divider or a line of embeds only the selection reaches onto.
 */
export const SOURCE_ATTRIBUTE = "data-show-source";

/**
 * Set on the line element the selection's focus is on. A checkbox offers to
 * become a task there, and a heading shows its level and chevron, while the
 * editor has focus (see editor.css).
 */
export const CARET_LINE_ATTRIBUTE = "data-caret-line";

/**
 * Set on a task's line element to the task's state: `open`, `done` or
 * `cancelled`. A done task's text steps back to ink-meta and a cancelled
 * one's to ink-faint, both struck through; a cancelled task's box holds a
 * dash.
 */
export const TASK_STATE_ATTRIBUTE = "data-task-state";

/**
 * Holds a list marker and the indent before it, drawn faint and hanging
 * outside the text, `marker-gap` left of it (see editor.css).
 */
export const LINE_MARK_CLASS = "kushi-line-mark";

/** Holds the whitespace right before a line's text, hanging just left of it, unseen. */
export const HANGING_SPACE_CLASS = "kushi-hanging-space";

/** Holds source drawn faint, such as a table's `|`, or a divider's `---` while the line shows its source. */
export const MARK_CLASS = "kushi-mark";

/**
 * Holds an inline delimiter (`**`, `*`, `==`, `~~`, `` ` ``), shown only
 * while it is expanded. Its `data-from` and `data-to` are the styled range
 * it delimits in the line, both delimiters included.
 */
export const INLINE_MARK_CLASS = "kushi-inline-mark";

/**
 * Styles drawn on one element around all of a styled range, delimiters
 * included, so it gets one background: a code span or a highlight.
 */
type BoxStyle = Extract<InlineStyle, "code" | "highlight">;

export const BOX_CLASSES: Readonly<Record<BoxStyle, string>> = {
  code: "kushi-code",
  highlight: "kushi-highlight",
};

const isBoxStyle = (style: InlineStyle): style is BoxStyle => style in BOX_CLASSES;

/**
 * Holds a whole link. Its `data-from` and `data-to` are the link's range in
 * the line. An external link also has `data-url`, where it points, and
 * `data-url-end`, where its URL ends in the line; an internal link has
 * `data-target`, the file it names as written, without a heading.
 */
export const LINK_CLASS = "kushi-link";

/** Holds what a link shows while collapsed: its text, underlined. */
const LINK_TEXT_CLASS = "kushi-link-text";

/** Holds a link's source (`[`, `](url)`, `[[`, `]]`), shown only while it is expanded. */
export const LINK_MARK_CLASS = "kushi-link-mark";

/**
 * Holds the `#` between an internal link's note and heading, which shows
 * as ` › ` while the link is collapsed (see editor.css). The `#` is in a
 * link-mark element inside it, so it hides with the link's other source.
 */
export const LINK_SEPARATOR_CLASS = "kushi-link-separator";

/** Where one embed's image (or the box saying why there is none) is drawn. */
export const FIGURE_CLASS = "kushi-figure";

/** Set on each figure to the target of the embed it is drawn for, as written. */
export const FIGURE_TARGET_ATTRIBUTE = "data-target";

/**
 * Set on the line element of a line that holds embeds and whitespace only:
 * its source is hidden, keeping its place, unless the line shows its source.
 */
export const EMBED_ONLY_ATTRIBUTE = "data-embed-only";

/*
 * The image area (`FIGURES_CLASS`) is drawn right after a line element that
 * holds embeds, or at the end of a table's cell that does. It is not
 * editable and not part of any line's text, so positions, the selection and
 * the caret's moves pass over it. It holds one figure per embed, in order.
 */

/** The image area drawn after each line element that has one. */
const figuresOf = new WeakMap<Element, HTMLElement>();

/** The embed each figure is drawn for. */
const embedsOfFigures = new WeakMap<Element, Embed>();

/** The embed `figure` (a `FIGURE_CLASS` element) is drawn for. */
export const embedOfFigure = (figure: Element): Embed =>
  embedsOfFigures.get(figure) ?? panic("a figure was drawn for no embed");

/** The image area for `embeds`: an empty figure for each, filled in by `attachEmbedImages`. */
const renderFigures = (embeds: readonly Embed[]): HTMLElement => {
  const area = document.createElement("div");
  area.className = FIGURES_CLASS;
  area.contentEditable = "false";
  for (const embed of embeds) {
    const figure = document.createElement("span");
    figure.className = FIGURE_CLASS;
    figure.setAttribute(FIGURE_TARGET_ATTRIBUTE, embed.target);
    embedsOfFigures.set(figure, embed);
    area.append(figure);
  }
  return area;
};

/**
 * The note embedded on line `index` of `note`, if it is to be drawn there
 * (note-embeds.ts) rather than as the link it is anywhere else.
 */
export type NoteEmbedAt = (note: NoteText, index: number) => NoteEmbed | undefined;

/** Where every embed of a note is drawn as a link. */
const noNoteEmbeds: NoteEmbedAt = () => undefined;

/** Set on the line element of a line that embeds a note drawn there: the note's title is drawn over its source. */
export const NOTE_EMBED_ATTRIBUTE = "data-note-embed";

/** What each such line element was drawn for. */
const noteEmbedsOfLines = new WeakMap<Element, NoteEmbed>();

/** The note embedded on the line element `line`, if it is drawn there. */
export const noteEmbedOfLine = (line: Element): NoteEmbed | undefined =>
  noteEmbedsOfLines.get(line);

/** Set on a link or an inline mark while the selection touches its range: its source shows. */
export const EXPANDED_ATTRIBUTE = "data-expanded";

export const STYLE_CLASSES: Readonly<Record<Exclude<InlineStyle, BoxStyle | "link">, string>> = {
  strong: "kushi-strong",
  em: "kushi-em",
  strike: "kushi-strike",
};

const styleClasses = (span: Span): string[] =>
  span.styles.flatMap((style) =>
    isBoxStyle(style) || style === "link" ? [] : [STYLE_CLASSES[style]],
  );

/** `raw` in a span element with `classes`, or a bare text node when there are none. */
const wrap = (raw: string, classes: readonly string[]): Node => {
  if (classes.length === 0) return document.createTextNode(raw);
  const element = document.createElement("span");
  element.className = classes.join(" ");
  element.append(raw);
  return element;
};

/** Records on `element` the range of the line that expands it (see `showInlineSource`). */
const setRange = (element: HTMLElement, range: TextRange): void => {
  element.dataset["from"] = String(range.from);
  element.dataset["to"] = String(range.to);
};

/** `raw` in an element of `className` that is drawn outside the line's text flow. */
const hanging = (raw: string, className: string): HTMLElement => {
  const element = document.createElement("span");
  element.className = className;
  element.setAttribute(HANGING_ATTRIBUTE, "");
  element.append(raw);
  return element;
};

/**
 * Makes a hanging element of a quote's `>` hang at its own level's text
 * edge (`--hang-level`, see editor.css) rather than the line's.
 */
const hangingAt = (element: HTMLElement, span: Span): HTMLElement => {
  if (span.hangLevel !== undefined) {
    element.dataset["hangLevel"] = String(span.hangLevel);
    element.style.setProperty("--hang-level", String(span.hangLevel));
  }
  return element;
};

/**
 * Draws one span of a line. Inside a code span, the strong, em and strike
 * styles are on the code element around it, so they are left off here.
 */
const renderSpan = (text: string, span: Span, inCode: boolean): Node => {
  const raw = text.slice(span.from, span.to);
  const classes = inCode ? [] : styleClasses(span);
  switch (span.role) {
    case "text":
      return wrap(raw, classes);
    case "mark":
      return wrap(raw, [...classes, MARK_CLASS]);
    case "inline-mark": {
      const element = document.createElement("span");
      element.className = [...classes, INLINE_MARK_CLASS].join(" ");
      setRange(element, span.styled ?? panic("an inline mark delimits no styled range"));
      element.append(raw);
      return element;
    }
    case "link-mark":
      return wrap(raw, [...classes, LINK_MARK_CLASS]);
    case "callout-mark":
      return wrap(raw, [CALLOUT_MARK_CLASS]);
    case "cell-mark":
      return wrap(raw, [CELL_MARK_CLASS]);
    case "cell-escape":
      return wrap(raw, [CELL_ESCAPE_CLASS]);
    case "cell-break": {
      const element = document.createElement("span");
      element.className = CELL_BREAK_CLASS;
      element.append(wrap(raw, [CELL_MARK_CLASS]), document.createElement("br"));
      return element;
    }
    case "link-separator": {
      const element = document.createElement("span");
      element.className = [...classes, LINK_SEPARATOR_CLASS].join(" ");
      element.append(wrap(raw, [LINK_MARK_CLASS]));
      return element;
    }
    case "heading-mark":
      return hanging(raw, HEADING_MARK_CLASS);
    case "line-mark":
      return hangingAt(hanging(raw, LINE_MARK_CLASS), span);
    case "bullet-mark":
      return hanging(raw, BULLET_MARK_CLASS);
    case "task-mark":
      return hanging(raw, TASK_MARK_CLASS);
    case "hanging-space":
      return hangingAt(hanging(raw, HANGING_SPACE_CLASS), span);
    default:
      return unreachable(span.role);
  }
};

/**
 * Draws a line's spans. Each link's spans go into one link element, its
 * text in a link-text element between its marks, so the link can collapse
 * and expand as a whole. A code span or highlight around a whole link is
 * drawn in pieces on either side of it and inside it.
 */
const renderSpans = (text: string, spans: readonly Span[]): Node[] => {
  const nodes: Node[] = [];
  for (let index = 0; index < spans.length;) {
    const link = spans[index]?.link;
    let end = index + 1;
    while (end < spans.length && spans[end]?.link?.from === link?.from) end += 1;
    const group = spans.slice(index, end);
    index = end;
    if (link === undefined) {
      nodes.push(...renderBoxes(text, group));
      continue;
    }
    const element = document.createElement("span");
    element.className = LINK_CLASS;
    setRange(element, link);
    if (link.kind === "external") {
      element.dataset["url"] = link.url;
      element.dataset["urlEnd"] = String(link.urlEnd);
    } else {
      element.dataset["target"] = text.slice(link.file.from, link.file.to);
    }
    const inText = (span: Span) => span.role !== "link-mark";
    const before = group.findIndex(inText);
    const after = group.findLastIndex(inText) + 1;
    const linkText = document.createElement("span");
    linkText.className = LINK_TEXT_CLASS;
    linkText.append(...renderBoxes(text, group.slice(before, after)));
    element.append(
      ...renderBoxes(text, group.slice(0, before)),
      linkText,
      ...renderBoxes(text, group.slice(after)),
    );
    nodes.push(element);
  }
  return nodes;
};

/**
 * Draws spans outside links, or within one part of a link. Consecutive
 * spans inside the same code span or highlight (delimiters and content) go
 * into one element for it, nested in the order the styles are, outermost
 * first. Two code spans or two highlights are never adjacent, since one
 * delimiter run cannot both close one and open the next. A code element
 * carries the styles around it, as its content is drawn without them.
 */
const renderBoxes = (
  text: string,
  spans: readonly Span[],
  boxed: ReadonlySet<BoxStyle> = new Set(),
): Node[] => {
  const nodes: Node[] = [];
  for (let index = 0; index < spans.length;) {
    const span = spans[index] ?? panic(`no span ${index}`);
    const box = span.styles.filter(isBoxStyle).find((style) => !boxed.has(style));
    if (box === undefined) {
      nodes.push(renderSpan(text, span, boxed.has("code")));
      index += 1;
      continue;
    }
    let end = index + 1;
    while (spans[end]?.styles.includes(box) === true) end += 1;
    const element = document.createElement("span");
    const carried = box === "code" ? styleClasses(span) : [];
    element.className = [BOX_CLASSES[box], ...carried].join(" ");
    element.append(...renderBoxes(text, spans.slice(index, end), new Set([...boxed, box])));
    nodes.push(element);
    index = end;
  }
  return nodes;
};

/**
 * Draws one line of raw text as an element. Its text content is exactly the
 * line's raw text; the images of its embeds go in an image area that
 * `placeLines` puts right after it. An empty line, or one ending in hanging text, ends in a
 * `<br>` so it has a row's height and the caret can sit on it.
 */
const renderLine = (
  note: NoteText,
  index: number,
  noteEmbed: NoteEmbed | undefined,
): HTMLElement => {
  const text = lineText(note, index);
  const description = describeNoteLine(note, index);
  const element = document.createElement("div");
  element.className = LINE_CLASS;
  element.dataset["kind"] = description.kind;
  if (description.kind === "heading") element.dataset["level"] = String(description.level);
  if ("part" in description) element.dataset["part"] = description.part;
  if (isListLine(description)) {
    element.style.setProperty("--list-level", String(description.level));
  }
  if (description.kind === "task") element.setAttribute(TASK_STATE_ATTRIBUTE, description.state);
  if (description.embedOnly === true) element.setAttribute(EMBED_ONLY_ATTRIBUTE, "");
  const embeds = embedsOf(description);
  if (embeds.length > 0) figuresOf.set(element, renderFigures(embeds));
  const quoteDepth =
    description.kind === "quote"
      ? description.depth
      : "quoteDepth" in description
        ? description.quoteDepth
        : undefined;
  if (quoteDepth !== undefined) {
    element.dataset["quoteDepth"] = String(quoteDepth);
    element.style.setProperty("--quote-depth", String(quoteDepth));
  }
  if (description.kind === "callout-title") {
    const tone = CALLOUT_TONES.get(description.callout.type);
    if (tone !== undefined) element.setAttribute(CALLOUT_TONE_ATTRIBUTE, tone);
    if (description.untitled) element.dataset["untitled"] = calloutTypeName(description.callout);
  }
  if (noteEmbed !== undefined) {
    noteEmbedsOfLines.set(element, noteEmbed);
    element.setAttribute(NOTE_EMBED_ATTRIBUTE, "");
    // It opens as a link does (link.ts).
    element.dataset["target"] = noteEmbed.target;
    element.append(wrap(text, [MARK_CLASS]));
  } else if (text !== "") element.append(...renderSpans(text, description.spans));
  const around = calloutsAround(note, index);
  const [callout] = around;
  const innermost = around.at(-1);
  if (callout !== undefined && innermost !== undefined) {
    for (const mark of element.querySelectorAll<HTMLElement>(
      `.${LINE_MARK_CLASS}[data-hang-level]`,
    )) {
      const level = Number(mark.dataset["hangLevel"]);
      if (callout.depth <= level && level <= innermost.depth) {
        mark.setAttribute(CALLOUT_QUOTE_ATTRIBUTE, "");
      }
    }
  }
  // Hanging text is out of the line's flow, so a line that ends in it (such
  // as a bare `#`) needs a <br> too, or it has no height and the next line
  // is drawn over it.
  const last = element.lastChild;
  if (last === null || (last instanceof Element && last.hasAttribute(HANGING_ATTRIBUTE))) {
    element.append(document.createElement("br"));
  }
  return element;
};

/** The text of a cell as it is read, without any source; a `<br>` is a line break. */
const cellReads = (text: string, spans: readonly Span[]): string =>
  spans
    .map(({ role, from, to }) =>
      role === "text" || role === "mark"
        ? text.slice(from, to)
        : role === "cell-break"
          ? "\n"
          : role === "link-separator"
            ? " › "
            : "",
    )
    .join("");

/**
 * Draws one cell. An empty one, or one ending in a `<br>`, ends in a `<br>`
 * element of its own, for the caret to sit on. `data-text` is what its
 * column's least width is worked out from (see editor.css).
 */
const renderCell = (text: string, cell: CellDescription, part: RowPart): HTMLElement => {
  const { spans, content, alignment, beyond } = cell;
  const element = document.createElement("span");
  element.className = CELL_CLASS;
  element.role = part === "header" ? "columnheader" : "cell";
  setRange(element, content);
  if (beyond !== undefined) element.dataset["beyond"] = String(beyond);
  if (alignment !== undefined) element.dataset["align"] = alignment;
  element.dataset["text"] = cellReads(text, spans);
  element.append(...renderSpans(text, spans));
  const written = spans.filter(({ role }) => role !== "cell-mark");
  if (written.length === 0 || written.at(-1)?.role === "cell-break") {
    const last = spans.at(-1);
    // Before the mark after the cell's text, if there is one; the one before it always is.
    const after = last?.role === "cell-mark" && spans.length > 1 ? element.lastChild : null;
    element.insertBefore(document.createElement("br"), after);
  }
  const embeds = spans.flatMap(({ embed }) => (embed === undefined ? [] : [embed]));
  if (embeds.length > 0) {
    const isEmbedOnly = written.every(
      (span) => span.embed !== undefined || text.slice(span.from, span.to).trim() === "",
    );
    if (isEmbedOnly) element.setAttribute(EMBED_ONLY_ATTRIBUTE, "");
    element.append(renderFigures(embeds));
  }
  return element;
};

/** Draws line `index` of `note` as a row of `table`. Like any line element, its text content is the line's raw text. */
const renderRow = (
  note: NoteText,
  table: Table,
  index: number,
  caret: number | undefined,
): HTMLElement => {
  const { part, cells } = describeTableRow(note, table, index, caret);
  const text = lineText(note, index);
  const element = document.createElement("div");
  element.className = LINE_CLASS;
  element.role = "row";
  element.dataset["kind"] = "table-row";
  element.dataset["part"] = part;
  if (part === "delimiter") element.append(text);
  else element.append(...cells.map((cell) => renderCell(text, cell, part)));
  return element;
};

/** Where `root` keeps the indent unit its lines were drawn with. */
const INDENT_UNIT_KEY = "indentUnit";

/** What a line is drawn by besides its own text and the indent unit. */
type LinePlace = {
  readonly block: BlockLine | undefined;
  /** Whether it is a callout's title. */
  readonly opensCallout: boolean;
  /** How deep the outermost and the innermost callout it is in are. */
  readonly calloutDepth: number | undefined;
  readonly innermostDepth: number | undefined;
  /** For a table's row, what it is drawn by besides its text; undefined where it is drawn as other lines are. */
  readonly row: string | undefined;
  /** Whether the note it embeds is drawn there. */
  readonly drawsNote: boolean;
};

/** The table line `index` is in, if it is drawn as one. */
const shownTableAt = (note: NoteText, index: number, tables: TableView): Table | undefined => {
  const table = tableAt(note, index);
  return table !== undefined && tables.shown.includes(table) ? table : undefined;
};

const caretOn = ({ caret }: TableView, index: number): number | undefined =>
  caret?.line === index ? caret.column : undefined;

const rowPlaceOf = (note: NoteText, index: number, tables: TableView): string | undefined => {
  const table = shownTableAt(note, index, tables);
  if (table === undefined) return undefined;
  const part = Math.min(index - table.from, 2);
  return [part, caretOn(tables, index), ...table.alignments].join(" ");
};

const placeOf = (
  note: NoteText,
  index: number,
  tables: TableView,
  noteEmbedAt: NoteEmbedAt,
): LinePlace => ({
  drawsNote: noteEmbedAt(note, index) !== undefined,
  row: rowPlaceOf(note, index, tables),
  block: noteContextOf(note).blocks[index],
  opensCallout: calloutOpeningAt(note, index) !== undefined,
  calloutDepth: calloutsAround(note, index)[0]?.depth,
  innermostDepth: calloutsAround(note, index).at(-1)?.depth,
});

const samePlace = (a: LinePlace | undefined, b: LinePlace): boolean =>
  a !== undefined &&
  a.row === b.row &&
  a.drawsNote === b.drawsNote &&
  sameBlockLine(a.block, b.block) &&
  a.opensCallout === b.opensCallout &&
  a.calloutDepth === b.calloutDepth &&
  a.innermostDepth === b.innermostDepth;

/** The place each line element was drawn for, so a redraw can tell whether it changed. */
const drawnPlaces = new WeakMap<Element, LinePlace>();

/** Draws line `index` of `note`, remembering the place it was drawn for. */
const drawLine = (
  note: NoteText,
  index: number,
  tables: TableView,
  noteEmbedAt: NoteEmbedAt,
): HTMLElement => {
  const table = shownTableAt(note, index, tables);
  const element =
    table === undefined
      ? renderLine(note, index, noteEmbedAt(note, index))
      : renderRow(note, table, index, caretOn(tables, index));
  drawnPlaces.set(element, placeOf(note, index, tables, noteEmbedAt));
  return element;
};

/**
 * Draws every line of the note into `root`, or, for a note only read, those
 * of `range`: it holds all of each block and callout it reaches.
 */
export const renderNote = (
  root: HTMLElement,
  note: NoteText,
  range = wholeNote(note),
  tables = allTables(note),
  noteEmbedAt = noNoteEmbeds,
): void => {
  root.dataset[INDENT_UNIT_KEY] = String(noteContextOf(note).indentUnit);
  root.replaceChildren();
  // By the note's numbering, with none for the lines not drawn.
  const lines: HTMLElement[] = [];
  for (let index = range.from; index <= range.to; index++)
    lines[index] = drawLine(note, index, tables, noteEmbedAt);
  placeLines(root, lines, note, tables, range);
};

/**
 * Redraws the lines an edit touched, and the lines whose place in a block,
 * a callout or a table it changed (typing a closing ``` redraws the lines it encloses). Every other
 * line element stays as it is. When the edit changed the note's indent unit,
 * every line's level may have changed, so the whole note is redrawn: the
 * price of letting notes indented by two and by four spaces both nest one
 * level per step (see `NoteContext`). With a change of no lines it redraws
 * those that `tables` or `noteEmbedAt` alone has drawn otherwise than they were. Of a note only
 * read, `parts` are the lines drawn before and those to draw now; the change is of the whole note
 * all the same. Returns the lines it drew, by the note's numbering.
 */
export const renderChange = (
  root: HTMLElement,
  note: NoteText,
  change: LineChange,
  tables: TableView = allTables(note),
  noteEmbedAt = noNoteEmbeds,
  parts?: { readonly before: LineRange; readonly now: LineRange },
): readonly number[] => {
  const { from, removed, inserted } = change;
  const range = parts?.now ?? wholeNote(note);
  if (root.dataset[INDENT_UNIT_KEY] !== String(noteContextOf(note).indentUnit)) {
    renderNote(root, note, range, tables, noteEmbedAt);
    return Array.from({ length: range.to - range.from + 1 }, (_, at) => range.from + at);
  }
  const elements = lineElementsOf(root);
  const shift = inserted - removed;
  if (parts === undefined && elements.length + shift !== note.lines.length) {
    panic(`the editor draws ${elements.length} lines; an edit replaced ${from}+${removed}`);
  }
  // By the numbering of the note before, with none for the lines not drawn of it.
  const old: HTMLElement[] = [];
  for (const [at, element] of elements.entries()) old[(parts?.before.from ?? 0) + at] = element;
  const drawn: number[] = [];
  const replacedBy = new Map<Element, HTMLElement>();
  const lines: HTMLElement[] = [];
  for (let index = range.from; index <= range.to; index++) {
    const kept =
      index < from ? old[index] : index >= from + inserted ? old[index - shift] : undefined;
    if (
      kept !== undefined &&
      samePlace(drawnPlaces.get(kept), placeOf(note, index, tables, noteEmbedAt))
    ) {
      lines[index] = kept;
      continue;
    }
    drawn.push(index);
    const line = drawLine(note, index, tables, noteEmbedAt);
    const replaced = kept ?? old[Math.min(index, from + removed - 1)];
    if (replaced !== undefined) replacedBy.set(line, replaced);
    lines[index] = line;
  }
  const isPlaced =
    drawn.length === 0 &&
    shift === 0 &&
    elements.length === range.to - range.from + 1 &&
    sameSources(root, tables);
  if (!isPlaced) {
    placeLines(root, lines, note, tables, range, replacedBy);
  }
  return drawn;
};

/** Whether as many tables are drawn as source as `tables` has. */
const sameSources = (root: HTMLElement, { sources }: TableView): boolean =>
  ownElements(root, `.${TABLE_CLASS}[${TABLE_SOURCE_ATTRIBUTE}]`).length === sources.length;

/**
 * Makes `root` draw `lines`, the line elements of `note`, in order: each
 * code block's lines, from its opening to its closing line, inside one block
 * element, each callout's inside one callout element, each table's inside
 * one table element, the line of a note drawn where it is embedded inside
 * the element for that, and every other line directly in `root`. Elements already in place are not moved, so the
 * browser lays out again only what changed. `replacedBy` has the line element
 * each new one was drawn in place of, whose table it stays in: with its
 * scrolling, and its button's focus.
 */
const placeLines = (
  root: HTMLElement,
  lines: readonly HTMLElement[],
  note: NoteText,
  tables: TableView,
  range = wholeNote(note),
  replacedBy: ReadonlyMap<Element, HTMLElement> = new Map(),
): void => {
  const { blocks } = noteContextOf(note);
  const reused = new Set<Element>();
  /**
   * The element of `className` that one of `elements` is in already, if it
   * `fits` and is not taken yet, so a block or callout keeps its element.
   */
  const existingAround = (
    elements: readonly HTMLElement[],
    className: string,
    fits: (element: HTMLElement) => boolean = () => true,
  ): HTMLElement | undefined => {
    for (const element of elements) {
      const around =
        element.closest<HTMLElement>(`.${className}`) ??
        replacedBy.get(element)?.closest<HTMLElement>(`.${className}`) ??
        null;
      if (around !== null && !reused.has(around) && fits(around)) return around;
    }
    return undefined;
  };

  const placedCodeBlock = (blockLines: readonly HTMLElement[]): HTMLElement => {
    const codeBlock = existingAround(blockLines, CODE_BLOCK_CLASS) ?? createCodeBlock();
    reused.add(codeBlock);
    const scroller =
      codeBlock.querySelector<HTMLElement>(`.${CODE_SCROLL_CLASS}`) ??
      panic("a code block has no scroller");
    placeChildren(scroller, blockLines);
    return codeBlock;
  };

  /** The element of a table, of the lines `rows`, in `depth` quotes, drawn as one or as its source. */
  const placedTable = (
    rows: readonly HTMLElement[],
    depth: number,
    isSource: boolean,
  ): HTMLElement => {
    const table = existingAround(rows, TABLE_CLASS) ?? createTable();
    reused.add(table);
    showTableIn(table, depth);
    showTableAs(table, isSource);
    placeChildren(
      table.querySelector<HTMLElement>(`.${TABLE_GRID_CLASS}`) ?? panic("a table has no grid"),
      rows,
    );
    return table;
  };

  /** The element that draws the note embedded on `line`, first of all that line; the rest is note-embeds.ts's. */
  const placedNoteEmbed = (line: HTMLElement): HTMLElement => {
    const embed = existingAround([line], NOTE_EMBED_CLASS) ?? createNoteEmbed();
    reused.add(embed);
    const before = embed.firstElementChild;
    if (before === line) return embed;
    if (before?.classList.contains(LINE_CLASS) === true) before.replaceWith(line);
    else embed.prepend(line);
    return embed;
  };

  /** The toggle of `callout`, drawn in `element`, named after its title. */
  const placedToggle = (element: HTMLElement, { from }: Callout): HTMLElement => {
    const toggle =
      element.querySelector<HTMLElement>(`:scope > .${CALLOUT_TOGGLE_CLASS}`) ??
      createCalloutToggle();
    const title = lines[from] ?? panic(`no line ${from}`);
    if (namedAfter.get(toggle) !== title) {
      toggle.ariaLabel = calloutName(note, from);
      namedAfter.set(toggle, title);
    }
    return toggle;
  };

  const placedCallout = (callout: Callout, nesting: number): HTMLElement => {
    const depth = String(callout.depth);
    const element =
      existingAround(
        lines.slice(callout.from, callout.to + 1),
        CALLOUT_CLASS,
        (around) => around.dataset["depth"] === depth,
      ) ?? createCallout(callout);
    reused.add(element);
    const children = itemsFrom(callout.from, callout.to, nesting + 1);
    if (callout.folding !== undefined) {
      // Right after the title, and what is drawn below that, so it comes before the toggles inside.
      const title = lines[callout.from] ?? panic(`no line ${callout.from}`);
      children.splice(figuresOf.has(title) ? 2 : 1, 0, placedToggle(element, callout));
    }
    placeChildren(element, children);
    return element;
  };

  /**
   * What draws lines `from` to `to`, all of them inside the same `nesting`
   * callouts: their elements, or those of the blocks and callouts they are in.
   */
  const itemsFrom = (from: number, to: number, nesting: number): HTMLElement[] => {
    const items: HTMLElement[] = [];
    for (let index = from; index <= to; index++) {
      const callout = calloutsAround(note, index)[nesting];
      if (callout !== undefined) {
        items.push(placedCallout(callout, nesting));
        index = callout.to;
        continue;
      }
      const line = lines[index] ?? panic(`no line ${index}`);
      const table = tableAt(note, index);
      const isSource = table !== undefined && tables.sources.includes(table);
      if (table !== undefined && (isSource || tables.shown.includes(table))) {
        const end = Math.min(table.to, to);
        const depth = quoteDepthOf(lineText(note, index));
        items.push(placedTable(lines.slice(index, end + 1), depth, isSource));
        index = end;
        continue;
      }
      const block = blocks[index];
      if (block?.block !== "code-block" || block.part !== "open") {
        items.push(noteEmbedsOfLines.has(line) ? placedNoteEmbed(line) : line);
        const figures = figuresOf.get(line);
        if (figures !== undefined) items.push(figures);
        continue;
      }
      let close = index + 1;
      while (close < lines.length && blocks[close]?.part !== "close") close++;
      if (close === lines.length)
        panic(`the code block opening at line ${index} has no closing line`);
      items.push(placedCodeBlock(lines.slice(index, close + 1)));
      index = close;
    }
    return items;
  };

  placeChildren(root, itemsFrom(range.from, range.to, 0));
};

/** An empty table element: a scroller with a grid for its lines, and the button that switches it. */
const createTable = (): HTMLElement => {
  const table = document.createElement("div");
  table.className = TABLE_CLASS;
  const scroller = document.createElement("div");
  scroller.className = TABLE_SCROLL_CLASS;
  const grid = document.createElement("div");
  grid.className = TABLE_GRID_CLASS;
  scroller.append(grid);
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = TABLE_TOGGLE_CLASS;
  toggle.contentEditable = "false";
  // Pressing it neither moves the caret nor takes the focus, nor starts a selection.
  toggle.addEventListener("mousedown", (event) => {
    event.preventDefault();
    event.stopPropagation();
  });
  table.append(scroller, toggle);
  return table;
};

/** Has the element of a table be where the text of its quote is, `depth` of them, or of the note (0). */
const showTableIn = (table: HTMLElement, depth: number): void => {
  const quoteDepth = depth === 0 ? undefined : String(depth);
  if (table.dataset["quoteDepth"] === quoteDepth) return;
  if (quoteDepth === undefined) {
    delete table.dataset["quoteDepth"];
    table.style.removeProperty("--quote-depth");
  } else {
    table.dataset["quoteDepth"] = quoteDepth;
    table.style.setProperty("--quote-depth", quoteDepth);
  }
};

/** What the button of each table's element says, by which it is known what `showTableAs` made of it. */
const labelOf = new WeakMap<HTMLElement, string>();

/** Has the element of a table draw it as one, or as its source, its button saying the other. */
const showTableAs = (table: HTMLElement, isSource: boolean): void => {
  const label = t(isSource ? editorMessages.showTable : editorMessages.showTableSource);
  if (labelOf.get(table) === label) return;
  labelOf.set(table, label);
  const grid = table.querySelector(`.${TABLE_GRID_CLASS}`);
  const role = isSource ? null : "table";
  if (grid !== null) grid.role = role;
  const toggle = table.querySelector(`.${TABLE_TOGGLE_CLASS}`);
  if (toggle !== null) toggle.textContent = label;
  table.toggleAttribute(TABLE_SOURCE_ATTRIBUTE, isSource);
};

/** Marks the table the selection's focus is in, and the cell, if it is in one. */
export const showCurrentCell = (
  root: HTMLElement,
  { shown, sources }: TableView,
  { focus }: Selection,
): void => {
  const isIn = ({ from, to }: Table): boolean => from <= focus.line && focus.line <= to;
  const current = new Set<Element>();
  // Most keys are typed outside tables, where there is nothing to look for in the note's elements.
  if (shown.some(isIn) || sources.some(isIn)) {
    const { node } = domFromPosition(root, focus);
    const element = node instanceof Element ? node : node.parentElement;
    for (const className of [TABLE_CLASS, CELL_CLASS]) {
      const around = element?.closest(`.${className}`);
      if (around != null) current.add(around);
    }
  }
  for (const element of currentOf.get(root) ?? []) {
    if (!current.has(element)) element.removeAttribute(CURRENT_ATTRIBUTE);
  }
  for (const element of current) {
    if (!element.hasAttribute(CURRENT_ATTRIBUTE)) element.setAttribute(CURRENT_ATTRIBUTE, "");
  }
  currentOf.set(root, current);
};

/** The table and the cell `showCurrentCell` last marked in each editor. */
const currentOf = new WeakMap<HTMLElement, ReadonlySet<Element>>();

/** The first line of the table whose button `target` is; undefined when it is none. */
export const tableToggledAt = (
  root: HTMLElement,
  target: EventTarget | null,
): number | undefined => {
  const toggle = target instanceof Element ? target.closest(`.${TABLE_TOGGLE_CLASS}`) : null;
  const first = toggle?.parentElement?.querySelector<HTMLElement>(`.${LINE_CLASS}`);
  return first == null ? undefined : lineElementsOf(root).indexOf(first);
};

/** An empty callout element, for a callout as deep as `callout`. */
const createCallout = ({ depth }: Callout): HTMLElement => {
  const element = document.createElement("div");
  element.className = CALLOUT_CLASS;
  element.dataset["depth"] = String(depth);
  element.style.setProperty("--callout-depth", String(depth));
  return element;
};

/** The title line element each toggle was named after, so it is named again only when that is redrawn. */
const namedAfter = new WeakMap<Element, Element>();

/** The text of `spans` of `text`, a line's, as it is read: without the marks around it. */
export const readsAs = (spans: readonly Span[], text: string): string =>
  spans
    .filter(({ role }) => role === "text" || role === "mark" || role === "link-separator")
    .map(({ role, from, to }) => (role === "link-separator" ? " › " : text.slice(from, to)))
    .join("")
    .trim();

/** A callout's title as it is read, or its type's name when it has none. */
const calloutName = (note: NoteText, title: number): string => {
  const description = describeNoteLine(note, title);
  if (description.kind !== "callout-title") return panic(`line ${title} opens no callout`);
  if (description.untitled) return calloutTypeName(description.callout);
  return readsAs(description.spans, lineText(note, title));
};

const createCalloutToggle = (): HTMLElement => {
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = CALLOUT_TOGGLE_CLASS;
  toggle.contentEditable = "false";
  toggle.ariaExpanded = "true";
  // Pressing it neither moves the caret nor takes the focus, nor starts a selection.
  toggle.addEventListener("mousedown", (event) => {
    event.preventDefault();
    event.stopPropagation();
  });
  return toggle;
};

/** The elements that draw the callouts of the note, in the order of `calloutsOf`. */
const calloutElementsOf = (root: HTMLElement): HTMLElement[] =>
  ownElements(root, `.${CALLOUT_CLASS}`);

/** Draws each callout folded or not, as `folds` has it, for the note `root` draws, or `range` of it. */
export const showFolds = (
  root: HTMLElement,
  { note, folded }: NoteFolds,
  range?: LineRange,
): void => {
  const callouts =
    range === undefined
      ? calloutsOf(note)
      : calloutsOf(note).filter(({ from }) => range.from <= from && from <= range.to);
  if (callouts.length === 0) return;
  for (const [index, element] of calloutElementsOf(root).entries()) {
    const { from } = callouts[index] ?? panic(`callout element ${index} draws no callout`);
    const isFolded = folded.has(from);
    if (element.hasAttribute(FOLDED_ATTRIBUTE) !== isFolded) {
      element.toggleAttribute(FOLDED_ATTRIBUTE, isFolded);
    }
    const toggle = element.querySelector(`:scope > .${CALLOUT_TOGGLE_CLASS}`);
    const expanded = String(!isFolded);
    if (toggle !== null && toggle.ariaExpanded !== expanded) toggle.ariaExpanded = expanded;
  }
};

/**
 * The title line of the callout that a press on `target` toggles: anywhere on
 * its title row for a finger, on its chevron for a mouse or a key (the caller
 * asks only then). Undefined off a title row, on one that cannot fold, and
 * while the title's source is being edited, where a tap places the caret.
 */
export const calloutToggledAt = (
  root: HTMLElement,
  target: EventTarget | null,
): number | undefined => {
  const pressed =
    target instanceof Element
      ? target.closest(`.${CALLOUT_TOGGLE_CLASS}, .${LINE_CLASS}[data-kind="callout-title"]`)
      : null;
  const callout = pressed?.parentElement;
  if (callout == null || !root.contains(callout) || embedAround(root, callout) !== undefined) {
    return undefined;
  }
  if (callout.querySelector(`:scope > .${CALLOUT_TOGGLE_CLASS}`) === null) return undefined;
  const title = callout.querySelector<HTMLElement>(`:scope > .${LINE_CLASS}`);
  if (
    title === null ||
    (title.hasAttribute(CALLOUT_SOURCE_ATTRIBUTE) && document.activeElement === root)
  )
    return undefined;
  return lineElementsOf(root).indexOf(title);
};

/**
 * The task mark whose box a press on `target` is on: the mark's own box, or
 * on a touch screen the room around it, which the space after the mark draws
 * over it (see editor.css). Null when it is on no box.
 */
export const taskMarkAt = (target: EventTarget | null): Element | null => {
  if (!(target instanceof Element)) return null;
  const mark = target.closest(`.${TASK_MARK_CLASS}`);
  if (mark !== null) return mark;
  const before = target.classList.contains(HANGING_SPACE_CLASS)
    ? target.previousElementSibling
    : null;
  return before?.classList.contains(TASK_MARK_CLASS) === true &&
    getComputedStyle(target, "::before").content !== "none"
    ? before
    : null;
};

const createNoteEmbed = (): HTMLElement => {
  const embed = document.createElement("div");
  embed.className = NOTE_EMBED_CLASS;
  return embed;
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
  copy.append(t(editorMessages.copyCode));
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
 * Sets `attribute` on exactly the line elements `marked`, under `root`,
 * touching no element whose state stays the same.
 */
const markLines = (root: HTMLElement, attribute: string, marked: ReadonlySet<Element>): void => {
  for (const element of root.querySelectorAll(`.${LINE_CLASS}[${attribute}]`)) {
    if (!marked.has(element)) element.removeAttribute(attribute);
  }
  for (const element of marked) {
    if (!element.hasAttribute(attribute)) element.setAttribute(attribute, "");
  }
};

/**
 * Draws the line marks that depend on where the selection is. The headings
 * and tasks the selection reaches into (see `linesShowingSource`) show their
 * raw `#`s or `- [ ]`, so the selected marks are drawn selected; every other
 * task shows its box. All of them hang outside the text, so nothing moves.
 * The line the selection's focus is on is marked, so a checkbox there offers
 * to become a task and a heading shows its level. Line `except` shows no source: the caret is on it because
 * what is under it was folded.
 */
export const showLineMarks = (
  root: HTMLElement,
  note: NoteText,
  selection: Selection,
  except: number | undefined,
): void => {
  const lineElements = lineElementsOf(root);
  const lines = linesShowingSource(note, selection).filter((line) => line !== except);
  const elementOf = (line: number): Element =>
    lineElements[line] ?? panic(`the editor has no line ${line}`);
  markLines(root, SOURCE_ATTRIBUTE, new Set(lines.map(elementOf)));
  markLines(root, CARET_LINE_ATTRIBUTE, new Set([elementOf(selection.focus.line)]));
};

/** Draws every line as rendered, wherever the selection is: what a note that is only read (閱讀) looks like. */
export const hideSource = (root: HTMLElement): void => {
  const none: ReadonlySet<Element> = new Set();
  for (const mark of [SOURCE_ATTRIBUTE, CARET_LINE_ATTRIBUTE, CALLOUT_SOURCE_ATTRIBUTE]) {
    markLines(root, mark, none);
  }
  for (const shown of root.querySelectorAll(`[${EXPANDED_ATTRIBUTE}]`)) {
    shown.removeAttribute(EXPANDED_ATTRIBUTE);
  }
  for (const current of currentOf.get(root) ?? []) current.removeAttribute(CURRENT_ATTRIBUTE);
  currentOf.delete(root);
};

/**
 * Scrolls the code block, the table or the source of an embedded note the selection's focus is in sideways,
 * just enough to show it, and the whole of the cell it is in if there is room,
 * beside a first column that stays in place. The browser does this for the caret it moves itself, but not
 * for a selection the editor sets after an edit. A pixel of the block takes
 * `scale` pixels of the window.
 */
export const revealFocusSideways = (root: HTMLElement, scale = 1): void => {
  const selection = document.getSelection();
  const focus = selection?.focusNode;
  if (selection == null || focus == null || !root.contains(focus)) return;
  const scroller = (focus instanceof Element ? focus : focus.parentElement)?.closest(
    `.${CODE_SCROLL_CLASS}, .${TABLE_SCROLL_CLASS}, .${LINE_CLASS}[${NOTE_EMBED_ATTRIBUTE}]`,
  );
  if (scroller == null || scroller.scrollWidth <= scroller.clientWidth) return;
  const point = document.createRange();
  point.setStart(focus, selection.focusOffset);
  const view = scroller.getBoundingClientRect();
  const cellElement = (focus instanceof Element ? focus : focus.parentElement)?.closest(
    `.${CELL_CLASS}`,
  );
  const cell = cellElement?.getBoundingClientRect();
  const left = (cellElement == null ? undefined : pinnedEndBeside(cellElement)) ?? view.left;
  const at = point.getBoundingClientRect();
  // An empty cell has no text to measure.
  const rect =
    cell !== undefined && (cell.width <= view.right - left || at.height === 0) ? cell : at;
  const padding = (parseFloat(getComputedStyle(scroller).paddingInlineEnd) || 0) * scale;
  const past = rect.right - view.right + padding;
  const before = left + padding - rect.left;
  if (past > 0) scroller.scrollLeft += past / scale;
  else if (before > 0) scroller.scrollLeft -= before / scale;
};

/**
 * Shows the source of each line of a callout the selection reaches: the
 * title line's `[!type]` with its `>`, and any other line's `>`. Not of
 * line `except`, a title the caret is on because its callout was folded.
 */
export const showCalloutSource = (
  root: HTMLElement,
  note: NoteText,
  selection: Selection,
  except: number | undefined,
): void => {
  const lineElements = lineElementsOf(root);
  const lines = linesShowingCalloutSource(note, selection).filter((line) => line !== except);
  const elements = lines.map(
    (line) => lineElements[line] ?? panic(`the editor has no line ${line}`),
  );
  markLines(root, CALLOUT_SOURCE_ATTRIBUTE, new Set(elements));
};

/** Every element that expands while the selection touches its range. */
const EXPANDING = `.${LINK_CLASS}, .${INLINE_MARK_CLASS}`;

/**
 * Expands every link and every inline mark whose range the selection
 * touches (the caret anywhere from before its opening source to after its
 * closing source, or a selection over any part of it) and collapses the
 * rest. Nested ranges each go by their own. The only caret move that changes
 * the layout, on purpose.
 */
export const showInlineSource = (root: HTMLElement, selection: Selection): void => {
  const { start, end } = orderedRange(selection);
  const lineElements = lineElementsOf(root);
  const expand = new Set<Element>();
  for (let line = start.line; line <= end.line; line++) {
    for (const element of lineElements[line]?.querySelectorAll<HTMLElement>(EXPANDING) ?? []) {
      const range: TextRange = {
        from: Number(element.dataset["from"]),
        to: Number(element.dataset["to"]),
      };
      if (selectionTouches(selection, line, range)) expand.add(element);
    }
  }
  for (const shown of root.querySelectorAll(`[${EXPANDED_ATTRIBUTE}]`)) {
    if (!expand.has(shown)) shown.removeAttribute(EXPANDED_ATTRIBUTE);
  }
  for (const element of expand) {
    if (!element.hasAttribute(EXPANDED_ATTRIBUTE)) element.setAttribute(EXPANDED_ATTRIBUTE, "");
  }
};
