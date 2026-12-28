import { panic } from "@kushi/core/lib/result/index.ts";
import {
  applyEditIntent,
  closingPreview,
  type Edit,
  type EditorState,
  isCollapsed,
  type LineChange,
  lineCount,
  lineText,
  orderedRange,
  type Position,
  type Selection,
  setSelection,
  type Table,
} from "@kushi/core/editor/core/index.ts";
import { composedTextOf, lineElementsOf, lineTextOf } from "./dom-position.ts";
import type { HeldSelection } from "./held-selection.ts";

/**
 * A composition in progress: the lines the browser may be editing, from the
 * selection it started on. Nothing outside these lines changes until it ends.
 */
export type Composition = {
  readonly start: Position;
  readonly end: Position;
  /** How many lines of the note come after the composition's lines. */
  readonly linesAfter: number;
  /** The selected text, when it stays on screen, after what is composed (see held-selection.ts). */
  readonly held?: HeldSelection;
  /** All that is composed so far. */
  readonly typed: string;
  /** Whether what was composed first is a symbol that goes around selected text. */
  readonly beganWithSymbol?: boolean;
};

export const startComposition = (state: EditorState, held?: HeldSelection): Composition => {
  const { start, end } = orderedRange(state.selection);
  const linesAfter = lineCount(state.note) - end.line - 1;
  return { start, end, linesAfter, typed: "", ...(held && { held }) };
};

/** `composition` once `typed` is all that is composed so far, drawing what goes with it. */
export const composed = (composition: Composition, typed: string): Composition => {
  composition.held?.show(typed);
  const beganWithSymbol =
    composition.beganWithSymbol ?? (typed === "" ? undefined : closingPreview(typed) !== "");
  return { ...composition, typed, ...(beganWithSymbol === undefined ? {} : { beganWithSymbol }) };
};

/**
 * Marks the line being composed on as having text or not, for editor.css to
 * give a blank line the height of text. Only the attribute changes: touching
 * the text would break off the composition. The mark goes when the
 * composition ends and the line is drawn again.
 */
export const showComposedText = (root: HTMLElement, { start }: Composition): void => {
  const line = lineElementsOf(root)[start.line];
  line?.toggleAttribute("data-composed", lineTextOf(line).trim() !== "");
};

/**
 * The edit a composition that ended with `typed` made to the model, and which
 * line elements to redraw so the DOM is the model's again. The edit's change
 * counts the model's lines; `redraw` counts the line elements the browser
 * left. In one of `tables`, those drawn as tables, the text goes in the cell
 * it was composed in.
 *
 * A symbol composed over selected text goes around it, whichever keys it was
 * typed with, and one called off leaves the text and the selection as they
 * were. Anything else is read back from the DOM the browser edited.
 */
export const endComposition = (
  root: HTMLElement,
  state: EditorState,
  composition: Composition,
  tables: readonly Table[],
  typed: string,
): { edit: Edit; redraw: LineChange } => {
  const { held, linesAfter } = composition;
  const lineElements = lineElementsOf(root);
  const from = composition.start.line;
  const removed = lineElements.length - linesAfter - from;
  const edit = ((): Edit => {
    if (!isCollapsed(state.selection) && closingPreview(typed) !== "") {
      return applyEditIntent(state, { _tag: "InsertText", text: typed, typed: true }, tables);
    }
    const { replaced, text } = composedIn(lineElements, state, composition);
    if (typed === "" && text === "" && (held !== undefined || composition.beganWithSymbol)) {
      return { state, change: { from, removed: 0, inserted: 0 } };
    }
    // Composed before the text that is held, it still replaces that.
    const isBeforeHeld = held !== undefined && isCollapsed(replaced);
    const over = isBeforeHeld ? state : setSelection(state, replaced);
    return applyEditIntent(over, { _tag: "InsertText", text }, tables);
  })();
  return {
    edit,
    redraw: { from, removed, inserted: lineCount(edit.state.note) - linesAfter - from },
  };
};

/** What the browser composed: the text, and the range of the model's text it replaced. */
const composedIn = (
  lineElements: readonly HTMLElement[],
  state: EditorState,
  composition: Composition,
): { replaced: Selection; text: string } => {
  const { held } = composition;
  // Before text that is held it composes at a caret, on that one line.
  const { start, end } = held === undefined ? composition : { start: held.start, end: held.start };
  const linesAfter = lineCount(state.note) - end.line - 1;
  const domLines = lineElements.slice(start.line, lineElements.length - linesAfter);
  if (domLines.length === 0) {
    panic(`a composition on lines ${start.line}-${end.line} left no line elements`);
  }
  const before = linesBetween(state, start.line, end.line).join("\n");
  const [only] = domLines;
  const after =
    only !== undefined && domLines.length === 1 && start.line === end.line
      ? composedTextOf(only, start, before)
      : domLines.map(lineTextOf).join("\n");

  // The browser keeps what was before the selection and what was after it;
  // the composed text is what differs in between.
  const startOffset = start.column;
  const endOffset = before.length - (lineText(state.note, end.line).length - end.column);
  const prefix = Math.min(commonPrefix(before, after), startOffset);
  const suffix = Math.min(
    commonSuffix(before, after),
    before.length - endOffset,
    after.length - prefix,
  );
  const isInserted = prefix === startOffset && before.length - suffix === startOffset;
  const replaced = isInserted
    ? { anchor: start, focus: start }
    : {
        anchor: positionIn(state, start.line, prefix),
        focus: positionIn(state, start.line, before.length - suffix),
      };
  return { replaced, text: after.slice(prefix, after.length - suffix) };
};

const linesBetween = (state: EditorState, first: number, last: number): string[] =>
  Array.from({ length: last - first + 1 }, (_, index) => lineText(state.note, first + index));

/** The position `offset` code units into the text from the start of line `first`, lines joined by one newline. */
const positionIn = (state: EditorState, first: number, offset: number): Position => {
  let line = first;
  let remaining = offset;
  while (remaining > lineText(state.note, line).length) {
    remaining -= lineText(state.note, line).length + 1;
    line += 1;
  }
  return { line, column: remaining };
};

const commonPrefix = (a: string, b: string): number => {
  let length = 0;
  while (length < a.length && length < b.length && a[length] === b[length]) length += 1;
  return length;
};

const commonSuffix = (a: string, b: string): number => {
  let length = 0;
  while (
    length < a.length &&
    length < b.length &&
    a[a.length - 1 - length] === b[b.length - 1 - length]
  ) {
    length += 1;
  }
  return length;
};
