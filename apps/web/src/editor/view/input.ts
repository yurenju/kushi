import { isComposition } from "@kushi/core/core/keyboard/index.ts";
import {
  comparePositions,
  type EditIntent,
  isCollapsed,
  type Position,
  type Selection,
} from "@kushi/core/editor/core/index.ts";
import {
  HANGING_ATTRIBUTE,
  LINE_CLASS,
  positionFromDom,
  readDomSelection,
  withoutHiddenEnds,
} from "./dom-position.ts";
import { isShortcut, platform } from "./keyboard.ts";
import { taskMarkAt } from "./render.ts";
import { AFTER_TEXT } from "./section-folds.ts";

/**
 * A caret move the editor may make itself: one character or one word left or
 * right, one row up or down, to the start of the line (Home, or Cmd+Left on Apple platforms) or to its
 * end (End, or Cmd+Right on Apple platforms).
 */
export type Motion =
  | "left"
  | "right"
  | "wordLeft"
  | "wordRight"
  | "lineStart"
  | "lineEnd"
  | RowMove;

/** Which way a key moves the caret by rows. */
export type RowMove = "up" | "down";

/** Undo or redo: which way to move through the undo steps. */
export type HistoryMove = "undo" | "redo";

/**
 * The input layer: turns browser events into edit intents and nothing
 * else. It never changes the model or the DOM itself, so it can be swapped
 * for one built on the EditContext API without touching the rest of the view.
 */
export type InputHandlers = {
  /**
   * An intent to apply. `range` is set when the browser says exactly what it
   * will change (for example Ctrl+Backspace deleting a word); otherwise the
   * intent applies to the current selection.
   */
  readonly onEditIntent: (intent: EditIntent, range: Selection | undefined) => void;
  /**
   * The browser moved the selection on its own (arrow keys, Home/End, mouse),
   * or, during a composition, as the composed text changed. `vertical` is
   * which way, when a key that moves by rows did it: the browser then
   * remembers the column to come back to, until the selection is set for it.
   */
  readonly onSelectionChange: (vertical: RowMove | undefined) => void;
  /**
   * The left button went down on the note's text, before the browser moves
   * the selection there: what the pointer is on must not move until
   * `onPressEnd`, or the selection would follow the text instead.
   */
  readonly onPressStart: () => void;
  /** The button of `onPressStart` was released. */
  readonly onPressEnd: () => void;
  /**
   * An IME took a key that may be for a symbol that goes around selected
   * text (`*`, `「`): a guess from the key alone, made while the selection is
   * still there. What it types, if anything, comes after.
   */
  readonly onSymbolKey: () => void;
  /** An IME composition started; until it ends the browser edits the DOM itself. */
  readonly onCompositionStart: () => void;
  /** The browser changed the composed text in the DOM; `typed` is all of it. */
  readonly onComposed: (typed: string) => void;
  /** The composition ended, committed as `typed` or cancelled; the DOM holds its result. */
  readonly onCompositionEnd: (typed: string) => void;
  /** The raw text of the selection, for copy and cut. */
  readonly selectedText: () => string;
  /**
   * Select All. The browser's own skips text it does not show, such as a
   * heading's hidden `#`s, so the editor selects the whole note itself.
   */
  readonly onSelectAll: () => void;
  /**
   * Whether Tab and Shift+Tab are the editor's here (they change a list
   * item's indent); when not, the browser moves the focus as usual.
   */
  readonly indentsItems: () => boolean;
  /** The shortcut that chooses what becomes of the caret's line as a task; returns whether it is a checkbox. */
  readonly onChooseTask: () => boolean;
  /**
   * A key that moves the caret, or with `extend` the selection's focus.
   * Returns true when the editor moved it; otherwise the browser does.
   */
  readonly onMotion: (motion: Motion, extend: boolean) => boolean;
  /**
   * The pointer pressed the marker drawn for hidden hanging text, such as a
   * heading's level marker or a task's box; `position` is the end of that
   * text. With `extend` (Shift held) the selection's focus moves there.
   * `byFinger` when it was a finger's tap, which should bring no keyboard.
   */
  readonly onMarkerPress: (position: Position, extend: boolean, byFinger: boolean) => void;
  /**
   * While the mouse drags a selection, the pointer went past the outer edge
   * of hanging text on the row it hangs on. The browser only finds the start
   * of the line's text there, not the hanging text, so the editor moves the
   * focus to `position`, the start of the hanging text.
   */
  readonly onDragPastHanging: (position: Position) => void;
  /** Files were pasted, and no text that would go in instead. */
  readonly onPasteImages: (files: readonly File[]) => void;
  /**
   * Undo or redo, from the keyboard or the browser's menus. The browser's
   * own history is never used: every edit is the editor's.
   */
  readonly onHistory: (move: HistoryMove) => void;
};

/** The intent for a `beforeinput` input type, or undefined to ignore the event. */
export const editIntentForInput = (
  inputType: string,
  text: string | undefined,
): EditIntent | undefined => {
  switch (inputType) {
    case "insertText":
      return text === undefined || text === ""
        ? undefined
        : { _tag: "InsertText", text, typed: true };
    case "insertReplacementText":
    case "insertFromYank":
      return text === undefined || text === "" ? undefined : { _tag: "InsertText", text };
    case "insertFromPaste":
      return text === undefined || text === "" ? undefined : { _tag: "Paste", text };
    case "insertParagraph":
      // Enter.
      return { _tag: "InsertLineBreak" };
    case "insertLineBreak":
      // Shift+Enter.
      return { _tag: "InsertBreakInItem" };
    case "deleteContentBackward":
      return { _tag: "DeleteBackward" };
    case "deleteContentForward":
      return { _tag: "DeleteForward" };
    case "insertFromDrop":
    case "deleteByDrag":
      // Drag and drop is not supported yet: moving text with the mouse does nothing.
      return undefined;
    default:
      // Word and line deletions, cut: delete what the browser targets.
      return inputType.startsWith("delete") ? { _tag: "DeleteSelection" } : undefined;
  }
};

/** Text an input event carries, from `data` or, for paste and drop, its plain text. */
const textOf = (event: InputEvent): string | undefined =>
  event.data ?? event.dataTransfer?.getData("text/plain") ?? undefined;

/**
 * Whether the event says it belongs to an IME composition (see
 * docs/agents/editor-input.md): a key an IME swallowed has keyCode 229.
 */
export const isCompositionEvent = (event: InputEvent | KeyboardEvent): boolean =>
  isComposition({
    isComposing: event.isComposing,
    keyCode: "keyCode" in event ? event.keyCode : 0,
  });

/** Whether the event belongs to an IME composition, by its own say or the composition in progress. */
const isComposing = (event: InputEvent | KeyboardEvent, composing: boolean): boolean =>
  composing || isCompositionEvent(event);

/** Whether an IME took the key of `event`, which may type a symbol that goes around selected text: those in wrapping.ts, where Zhuyin has them. */
const isSymbolKey = (event: KeyboardEvent): boolean => {
  if (event.keyCode !== 229 || event.ctrlKey || event.metaKey || event.altKey) return false;
  switch (event.code) {
    case "BracketLeft":
    case "Backquote":
    case "NumpadMultiply":
      return true;
    case "Digit8":
      return event.shiftKey;
    case "Equal":
      return !event.shiftKey;
    default:
      return false;
  }
};

/** The undo or redo a key press asks for, by the shortcuts of the two commands. */
const historyMoveOf = (event: KeyboardEvent): HistoryMove | undefined =>
  isShortcut("undo", event) ? "undo" : isShortcut("redo", event) ? "redo" : undefined;

/** The undo or redo a `beforeinput` input type asks for, from the browser's menus. */
const historyMoveForInput = (inputType: string): HistoryMove | undefined => {
  if (inputType === "historyUndo") return "undo";
  return inputType === "historyRedo" ? "redo" : undefined;
};

/** Whether a key press is Tab or Shift+Tab, with no other modifier. */
const isTab = (event: KeyboardEvent): boolean =>
  event.key === "Tab" && !event.ctrlKey && !event.metaKey && !event.altKey;

/** The caret move a key press asks for, or undefined when it is not one the editor makes. */
const motionOf = (event: KeyboardEvent): { motion: Motion; extend: boolean } | undefined => {
  const extend = event.shiftKey;
  if (event.altKey || event.ctrlKey) {
    const byWord = platform() === "apple" ? !event.ctrlKey : !event.altKey;
    if (!byWord || event.metaKey) return undefined;
    if (event.key === "ArrowLeft") return { motion: "wordLeft", extend };
    return event.key === "ArrowRight" ? { motion: "wordRight", extend } : undefined;
  }
  if (event.metaKey) {
    if (platform() !== "apple") return undefined;
    if (event.key === "ArrowLeft") return { motion: "lineStart", extend };
    return event.key === "ArrowRight" ? { motion: "lineEnd", extend } : undefined;
  }
  switch (event.key) {
    case "ArrowLeft":
      return { motion: "left", extend };
    case "ArrowRight":
      return { motion: "right", extend };
    case "Home":
      return { motion: "lineStart", extend };
    case "End":
      // On Apple platforms End scrolls, and the caret stays.
      return platform() === "apple" ? undefined : { motion: "lineEnd", extend };
    case "ArrowUp":
      return { motion: "up", extend };
    case "ArrowDown":
      return { motion: "down", extend };
    default:
      return undefined;
  }
};

/** The keys that move the caret by rows, and which way. */
const VERTICAL_KEYS: ReadonlyMap<string, RowMove> = new Map([
  ["ArrowUp", "up"],
  ["ArrowDown", "down"],
  ["PageUp", "up"],
  ["PageDown", "down"],
]);

/** Which way a key press moves the caret by rows; with Ctrl, Alt or Meta it goes by paragraphs, or further. */
const rowMoveOf = (event: KeyboardEvent): RowMove | undefined =>
  event.ctrlKey || event.altKey || event.metaKey ? undefined : VERTICAL_KEYS.get(event.key);

/**
 * Hidden hanging text is never hit by the pointer itself: a press on it is a
 * press on the marker drawn in its place (generated content of the element).
 */
const pressedMarker = (event: MouseEvent): Element | undefined => {
  const target = taskMarkAt(event.target) ?? event.target;
  return target instanceof Element &&
    target.hasAttribute(HANGING_ATTRIBUTE) &&
    getComputedStyle(target).visibility === "hidden"
    ? target
    : undefined;
};

/**
 * The start of the hanging text the pointer at `x`, `y` is past, on the line
 * where the DOM selection's focus is: of the line's hanging elements whose
 * outer (left) edge the pointer is left of, the nearest one, on the row it
 * hangs on or above it. A line can hang several, each at its own place (a
 * nested quote's `>`s), and the one nearest the pointer is where the
 * selection reaches. Undefined anywhere else.
 */
const hangingStartPast = (root: HTMLElement, x: number, y: number): Position | undefined => {
  const focus = document.getSelection()?.focusNode ?? null;
  if (focus === null || !root.contains(focus)) return undefined;
  const element = focus instanceof Element ? focus : focus.parentElement;
  const line = element?.closest(`.${LINE_CLASS}`) ?? null;
  if (line === null) return undefined;
  let nearest: { element: Element; box: DOMRect } | undefined;
  // Where the row they all hang on ends: the space after a task's mark can be taller (see editor.css).
  let rowEnd = Infinity;
  for (const hanging of line.querySelectorAll(`[${HANGING_ATTRIBUTE}]`)) {
    const box = hanging.getBoundingClientRect();
    rowEnd = Math.min(rowEnd, box.bottom);
    if (x < box.left && (nearest === undefined || box.left < nearest.box.left)) {
      nearest = { element: hanging, box };
    }
  }
  if (nearest === undefined || y >= rowEnd) return undefined;
  return positionFromDom(root, nearest.element, 0);
};

/**
 * Listens to `root` and reports edit intents and selection changes. During a
 * composition the browser edits the DOM itself and nothing is reported.
 * Returns a function that stops listening.
 */
export const attachInput = (root: HTMLElement, handlers: InputHandlers): (() => void) => {
  let composing = false;
  /** Where the pointer is while the left button drags a selection that began in the editor. */
  let drag: { x: number; y: number } | undefined;
  /** Which way the last key or press moves by rows, if it does. */
  let vertical: RowMove | undefined;

  const endDrag = () => {
    if (drag === undefined) return;
    drag = undefined;
    handlers.onPressEnd();
  };

  const onBeforeInput = (event: InputEvent) => {
    // Chrome cannot cancel beforeinput during composition; let the IME work.
    if (isComposing(event, composing)) return;
    event.preventDefault();
    const move = historyMoveForInput(event.inputType);
    if (move !== undefined) {
      handlers.onHistory(move);
      return;
    }
    const intent = editIntentForInput(event.inputType, textOf(event));
    if (intent === undefined) return;
    const range = targetRange(root, event, intent);
    if (range !== undefined && isWrongWay(root, event, range)) {
      handlers.onEditIntent({ _tag: "DeleteBackward" }, undefined);
      return;
    }
    handlers.onEditIntent(intent, range);
  };

  const onCompositionStart = () => {
    composing = true;
    handlers.onCompositionStart();
  };
  const onInput = (event: Event) => {
    if (composing) handlers.onComposed(event instanceof InputEvent ? (event.data ?? "") : "");
  };
  const onCompositionEnd = (event: CompositionEvent) => {
    composing = false;
    handlers.onCompositionEnd(event.data);
  };

  /** Moves the focus to hanging text's start when a drag has gone past it. */
  const followDrag = () => {
    if (composing || drag === undefined) return;
    const start = hangingStartPast(root, drag.x, drag.y);
    if (start !== undefined) handlers.onDragPastHanging(start);
  };

  const onSelectionChange = () => {
    handlers.onSelectionChange(vertical);
    followDrag();
  };

  // A move that leaves the browser's selection as it was fires no
  // selectionchange (the browser finds the same start of text again), so
  // every move is followed once the browser has updated the selection.
  let frame: number | undefined;
  const onMouseMove = (event: MouseEvent) => {
    if (drag === undefined) return;
    // The button can be released outside the window, where no mouseup reaches us.
    if ((event.buttons & 1) === 0) {
      endDrag();
      return;
    }
    drag = { x: event.clientX, y: event.clientY };
    if (frame !== undefined) return;
    frame = requestAnimationFrame(() => {
      frame = undefined;
      followDrag();
    });
  };

  const onKeyDown = (event: KeyboardEvent) => {
    vertical = rowMoveOf(event);
    // A browser may only tell of the key once it composes, which works too (see `endComposition`).
    if (!composing && isSymbolKey(event)) handlers.onSymbolKey();
    if (isComposing(event, composing)) return;
    if (isShortcut("selectAll", event)) {
      event.preventDefault();
      handlers.onSelectAll();
      return;
    }
    const move = historyMoveOf(event);
    if (move !== undefined) {
      event.preventDefault();
      handlers.onHistory(move);
      return;
    }
    if (isShortcut("lineTask", event)) {
      if (handlers.onChooseTask()) event.preventDefault();
      return;
    }
    if (isTab(event) && handlers.indentsItems()) {
      event.preventDefault();
      handlers.onEditIntent({ _tag: event.shiftKey ? "OutdentItem" : "IndentItem" }, undefined);
      return;
    }
    const motion = motionOf(event);
    if (motion !== undefined && handlers.onMotion(motion.motion, motion.extend)) {
      event.preventDefault();
    }
  };

  /** Whether what was pressed last was so with a finger: the browser makes a mousedown of a tap. */
  let byFinger = false;
  const onPointerDown = (event: PointerEvent) => {
    byFinger = event.pointerType === "touch";
  };

  const onMouseDown = (event: MouseEvent) => {
    vertical = undefined;
    if (composing || event.button !== 0) return;
    // A press on what follows a line's text is not one on the text: the caret and the focus stay.
    if (event.target instanceof Element && event.target.closest(AFTER_TEXT) !== null) {
      event.preventDefault();
      return;
    }
    const marker = pressedMarker(event);
    if (marker === undefined) {
      drag = { x: event.clientX, y: event.clientY };
      handlers.onPressStart();
      return;
    }
    const position = positionFromDom(root, marker, marker.childNodes.length);
    if (position === undefined) return;
    event.preventDefault();
    handlers.onMarkerPress(position, event.shiftKey, byFinger);
  };

  // Copy and cut write the raw Markdown, symbols included, as plain text only.
  const onCopy = (event: ClipboardEvent) => {
    if (composing || event.clipboardData === null) return;
    event.preventDefault();
    event.clipboardData.setData("text/plain", handlers.selectedText());
  };
  const onCut = (event: ClipboardEvent) => {
    onCopy(event);
    if (event.defaultPrevented) handlers.onEditIntent({ _tag: "DeleteSelection" }, undefined);
  };
  // Text can neither be dragged out nor dropped in yet; files are for what is around the editor (`insertImages`).
  const onDrag = (event: DragEvent) => {
    if (event.dataTransfer?.types.includes("Files") !== true) event.preventDefault();
  };
  // Paste only ever reads text/plain and files, so formatting from other apps stays out.
  const onPaste = (event: ClipboardEvent) => {
    if (composing || event.clipboardData === null) return;
    event.preventDefault();
    const text = event.clipboardData.getData("text/plain");
    const files = [...event.clipboardData.files];
    if (files.length > 0 && saysNoMoreThan(text, files)) {
      handlers.onPasteImages(files);
      return;
    }
    const intent = editIntentForInput("insertFromPaste", text);
    if (intent !== undefined) handlers.onEditIntent(intent, undefined);
  };

  root.addEventListener("beforeinput", onBeforeInput);
  root.addEventListener("keydown", onKeyDown);
  root.addEventListener("pointerdown", onPointerDown);
  root.addEventListener("mousedown", onMouseDown);
  root.addEventListener("compositionstart", onCompositionStart);
  root.addEventListener("input", onInput);
  root.addEventListener("compositionend", onCompositionEnd);
  root.addEventListener("copy", onCopy);
  root.addEventListener("cut", onCut);
  root.addEventListener("paste", onPaste);
  root.addEventListener("dragstart", onDrag);
  root.addEventListener("drop", onDrag);
  document.addEventListener("selectionchange", onSelectionChange);
  document.addEventListener("mousemove", onMouseMove);
  document.addEventListener("mouseup", endDrag);
  return () => {
    root.removeEventListener("beforeinput", onBeforeInput);
    root.removeEventListener("keydown", onKeyDown);
    root.removeEventListener("pointerdown", onPointerDown);
    root.removeEventListener("mousedown", onMouseDown);
    root.removeEventListener("compositionstart", onCompositionStart);
    root.removeEventListener("input", onInput);
    root.removeEventListener("compositionend", onCompositionEnd);
    root.removeEventListener("copy", onCopy);
    root.removeEventListener("cut", onCut);
    root.removeEventListener("paste", onPaste);
    root.removeEventListener("dragstart", onDrag);
    root.removeEventListener("drop", onDrag);
    document.removeEventListener("selectionchange", onSelectionChange);
    document.removeEventListener("mousemove", onMouseMove);
    document.removeEventListener("mouseup", endDrag);
    if (frame !== undefined) cancelAnimationFrame(frame);
  };
};

/**
 * Whether `text`, pasted along with `files`, is nothing but their names, as
 * file managers write them. A spreadsheet's cells come as text and as a
 * picture of them: those are pasted as text.
 */
const saysNoMoreThan = (text: string, files: readonly File[]): boolean =>
  text
    .split(/\r\n|\r|\n/)
    .every((line) => line.trim() === "" || files.some(({ name }) => name === line.trim()));

/** The range a selection-deleting intent targets, when the browser names one. */
const targetRange = (
  root: HTMLElement,
  event: InputEvent,
  intent: EditIntent,
): Selection | undefined => {
  if (intent._tag !== "DeleteSelection") return undefined;
  const [range] = event.getTargetRanges();
  if (range === undefined) return undefined;
  const anchor = positionFromDom(root, range.startContainer, range.startOffset);
  const focus = positionFromDom(root, range.endContainer, range.endOffset);
  if (anchor === undefined || focus === undefined) return undefined;
  const { start, end } = withoutHiddenEnds(root, anchor, focus);
  return { anchor: start, focus: end };
};

/**
 * Whether a word or a line to delete before the caret is, as the browser has
 * it, after it: Chromium looks for it in what is folded right before the
 * caret, sees nothing there, and takes the word after it instead.
 */
const isWrongWay = (root: HTMLElement, event: InputEvent, { anchor }: Selection): boolean => {
  if (!event.inputType.endsWith("Backward")) return false;
  const selection = readDomSelection(root);
  return (
    selection !== undefined &&
    isCollapsed(selection) &&
    comparePositions(anchor, selection.focus) >= 0
  );
};
