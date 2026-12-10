// The kai face for Chinese in *em*, in the weights editor.css relies on.
// Bundled so it works where LXGW WenKai TC is not installed, such as phones;
// split by unicode-range, so only the slices a note uses are downloaded.
import "@fontsource/lxgw-wenkai-tc/300.css";
import "@fontsource/lxgw-wenkai-tc/400.css";
import "@fontsource/lxgw-wenkai-tc/700.css";
import "./editor.css";
import {
  applyCommand,
  caret as caretAt,
  type Command,
  createState,
  type EditorState,
  initialKeyboardGuess,
  isCollapsed,
  type KeyboardGuess,
  observeKeyboard,
  type Position,
  type Selection,
  selectAll,
  selectedText,
  serializeNoteText,
  setSelection,
  tapAction,
  virtualKeyboardShown,
} from "../core/index.ts";
import { type CaretRect, caretRectAt, createCaret, selectionCaretRect } from "./caret.ts";
import { type Composition, endComposition, startComposition } from "./composition.ts";
import {
  domFromPosition,
  positionFromDom,
  readDomSelection,
  writeDomSelection,
} from "./dom-position.ts";
import { createEditButton } from "./edit-button.ts";
import { attachInput } from "./input.ts";
import { renderChange, renderNote, showHeadingSource } from "./render.ts";
import { type Viewport, windowViewport } from "./viewport.ts";

export type { Viewport } from "./viewport.ts";

export type EditorView = {
  /** The element that holds the text; each child draws one line of the note. */
  readonly element: HTMLElement;
  readonly state: () => EditorState;
  /** The note's raw text. */
  readonly text: () => string;
  /** Moves the selection, in the model and on screen. */
  readonly select: (selection: Selection) => void;
  /** Starts editing at the current selection. */
  readonly focus: () => void;
  readonly destroy: () => void;
};

export type EditorOptions = {
  /** The visible part of the window; defaults to the window's visual viewport. */
  readonly viewport?: Viewport;
};

/** How long after editing starts a virtual keyboard has had time to come up. */
const KEYBOARD_SETTLE_MS = 500;

/**
 * Half the side of the square around the drawn caret that a tap counts as
 * landing on it: together a `touch-target` (44px).
 */
const CARET_HIT_RADIUS = 22;

/**
 * Mounts an editor for `text` inside `host`. The model is the only source
 * of truth: input becomes commands, commands change the model, and only the
 * lines a command touched are redrawn.
 *
 * The note starts out being read, not edited: the text is not editable, so
 * a tap on a phone brings up no keyboard. A mouse click edits right away; a
 * finger tap only places the caret, with an Edit button below it, unless a
 * hardware keyboard looks attached (see core/keyboard-guess.ts).
 */
export const mountEditor = (
  host: HTMLElement,
  text: string,
  options: EditorOptions = {},
): EditorView => {
  const viewport = options.viewport ?? windowViewport();
  let state = createState(text);

  const container = document.createElement("div");
  container.className = "kushi-editor";
  const element = document.createElement("div");
  element.className = "kushi-editor-text";
  element.contentEditable = "false";
  // Keyboard users reach the text with Tab; focusing it starts editing.
  element.tabIndex = 0;
  element.spellcheck = false;
  element.role = "textbox";
  element.ariaMultiLine = "true";
  element.translate = false;
  container.append(element);
  host.append(container);
  renderNote(element, state.note);
  const caret = createCaret(container);
  const editButton = createEditButton(container, () => startEditing(lastPointerType !== "mouse"));

  /** Whether the text is editable; otherwise it is being read. */
  let editing = false;
  /** While reading: a finger tap placed the caret, so it and the Edit button show. */
  let placed = false;
  let guess: KeyboardGuess = initialKeyboardGuess;
  /** The `pointerType` of the latest press on the editor or its Edit button. */
  let lastPointerType = "";
  /** A finger or pen is down on the text, so a focus that follows comes from it. */
  let touchGesture = false;
  /** Editing was started by a finger or pen, so stopping leaves the caret placed. */
  let byTouch = false;
  /** While editing: a virtual keyboard came up, so its going down means "done". */
  let keyboardUp = false;
  let settleTimer: ReturnType<typeof setTimeout> | undefined;

  /** Where the caret is drawn now, if anywhere. */
  const caretRect = (): CaretRect | undefined => {
    if (editing) return selectionCaretRect(element);
    if (!placed || !isCollapsed(state.selection)) return undefined;
    const point = domFromPosition(element, state.selection.focus);
    return caretRectAt(element, point.node, point.offset);
  };

  /** Redraws what depends on where the caret is. */
  const selectionMoved = () => {
    showHeadingSource(element, state.note, state.selection);
    drawCaret();
  };

  const drawCaret = () => {
    const rect = caretRect();
    caret.update(rect);
    editButton.update(editing ? undefined : rect);
  };

  const select = (selection: Selection) => {
    state = setSelection(state, selection);
    if (editing) writeDomSelection(element, state.selection);
    selectionMoved();
  };

  /** Scrolls the caret's line into the part of the window the keyboard leaves visible. */
  const revealCaret = () => {
    const rect = caretRect();
    if (rect === undefined) return;
    const visible = viewport.visibleArea();
    // Keep one line of room on either side.
    const room = rect.height;
    const below = rect.top + rect.height + room - visible.bottom;
    const above = visible.top - (rect.top - room);
    if (below > 0) window.scrollBy(0, below);
    else if (above > 0) window.scrollBy(0, -above);
  };

  const setEditable = (on: boolean) => {
    editing = on;
    element.contentEditable = on ? "true" : "false";
    if (on) placed = false;
  };

  /** Makes the text editable and focuses it with the caret at the model's selection. */
  const startEditing = (fromTouch: boolean) => {
    setEditable(true);
    byTouch = fromTouch;
    element.focus({ preventScroll: true });
    writeDomSelection(element, state.selection);
    selectionMoved();
    revealCaret();
  };

  /** Back to reading; a caret placed by a finger stays, with its Edit button. */
  const stopEditing = () => {
    if (!editing) return;
    setEditable(false);
    keyboardUp = false;
    clearTimeout(settleTimer);
    placed = byTouch && tapAction(guess, "touch") === "place-caret";
    selectionMoved();
  };

  /** The model position under a point in client coordinates, if it is on the text. */
  const positionAtPoint = (x: number, y: number): Position | undefined => {
    const hit = document.caretPositionFromPoint(x, y);
    if (hit === null || !element.contains(hit.offsetNode)) return undefined;
    return positionFromDom(element, hit.offsetNode, hit.offset);
  };

  const onCaret = (x: number, y: number): boolean => {
    const rect = caretRect();
    if (rect === undefined) return false;
    const middle = rect.top + rect.height / 2;
    const reach = Math.max(CARET_HIT_RADIUS, rect.height / 2);
    return Math.abs(x - rect.left) <= CARET_HIT_RADIUS && Math.abs(y - middle) <= reach;
  };

  const onPointerDown = (event: PointerEvent) => {
    lastPointerType = event.pointerType;
    if (editing || !(event.target instanceof Node) || !element.contains(event.target)) return;
    touchGesture = event.pointerType !== "mouse";
    // A mouse edits as on a computer: the browser focuses the now editable
    // text and places the caret, and dragging selects. Only the main button:
    // others may not focus the text, which would leave it editable unfocused.
    if (event.pointerType === "mouse" && event.button === 0) {
      setEditable(true);
      byTouch = false;
    }
  };

  /** A gesture that scrolled or long-pressed brings no click, nor a focus from a tap. */
  const onPointerCancel = () => {
    touchGesture = false;
  };

  /** A tap on the text while reading: a finger or pen, since a mouse press starts editing. */
  const onClick = (event: MouseEvent) => {
    touchGesture = false;
    if (editing) return;
    // Links open as they do on any page.
    if (event.target instanceof Element && event.target.closest("a[href]") !== null) return;
    if (placed && onCaret(event.clientX, event.clientY)) {
      startEditing(true);
      return;
    }
    const position = positionAtPoint(event.clientX, event.clientY);
    if (position === undefined) return;
    state = setSelection(state, caretAt(position.line, position.column));
    if (tapAction(guess, lastPointerType) === "edit") {
      startEditing(true);
    } else {
      // A long-press selection on the text is the browser's own; a tap
      // elsewhere ends it, as it would on any page, even where the platform
      // leaves it up.
      const native = document.getSelection();
      if (native?.anchorNode != null && element.contains(native.anchorNode)) {
        native.removeAllRanges();
      }
      placed = true;
      selectionMoved();
    }
  };

  const onFocus = () => {
    if (editing) {
      drawCaret();
    } else if (touchGesture) {
      // A tap focuses the text only to read it; keep it unfocused like any page text.
      element.blur();
      return;
    } else {
      // Tab, or a script: start editing where the caret was.
      startEditing(false);
    }
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => {
      if (!editing) return;
      guess = observeKeyboard(guess, {
        _tag: "EditSettled",
        keyboardInset: viewport.keyboardInset(),
      });
    }, KEYBOARD_SETTLE_MS);
  };

  const onBlur = () => {
    // Switching to another window keeps editing; focus comes back with it.
    if (document.hasFocus()) stopEditing();
    else drawCaret();
  };

  const onKeyDown = () => {
    touchGesture = false;
    if (editing || isEditable(document.activeElement)) return;
    guess = observeKeyboard(guess, { _tag: "KeyDownWhileViewing" });
  };

  const onViewportResize = () => {
    const inset = viewport.keyboardInset();
    guess = observeKeyboard(guess, { _tag: "ViewportResized", keyboardInset: inset });
    // The text may have reflowed, as when a phone is turned.
    drawCaret();
    if (!editing) return;
    if (virtualKeyboardShown(inset)) {
      keyboardUp = true;
      revealCaret();
    } else if (keyboardUp) {
      // The keyboard was put away: done editing.
      stopEditing();
      element.blur();
    }
  };

  // While composing, the browser edits the DOM and nothing is redrawn, so
  // the IME's candidate window stays put; the model catches up at the end.
  let composition: Composition | undefined;

  const applyAndRender = (command: Command, range: Selection | undefined) => {
    // While reading the text cannot change: a cut of a long-press selection only copies.
    if (!editing) return;
    const target = range === undefined ? syncedState() : setSelection(state, range);
    const edit = applyCommand(target, command);
    state = edit.state;
    renderChange(element, state.note, edit.change);
    writeDomSelection(element, state.selection);
    selectionMoved();
  };

  /** The state with the selection the DOM has now, which the browser may have moved. */
  const syncedState = (): EditorState => {
    const selection = readDomSelection(element);
    return selection === undefined ? state : setSelection(state, selection);
  };

  const detachInput = attachInput(element, {
    onCommand: applyAndRender,
    selectedText: () => selectedText(syncedState()),
    onSelectAll: () => select(selectAll(state).selection),
    onSelectionChange: () => {
      // While reading, a selection made by long-pressing is the browser's own.
      if (!editing) return;
      if (composition === undefined) {
        state = syncedState();
        selectionMoved();
      } else {
        drawCaret();
      }
    },
    onCompositionStart: () => {
      state = syncedState();
      selectionMoved();
      composition = startComposition(state);
    },
    onCompositionEnd: () => {
      if (composition === undefined) return;
      const ended = endComposition(element, state, composition);
      composition = undefined;
      state = ended.state;
      renderChange(element, state.note, ended.redraw);
      writeDomSelection(element, state.selection);
      selectionMoved();
    },
  });
  container.addEventListener("pointerdown", onPointerDown);
  container.addEventListener("pointercancel", onPointerCancel);
  element.addEventListener("click", onClick);
  element.addEventListener("focus", onFocus);
  element.addEventListener("blur", onBlur);
  document.addEventListener("keydown", onKeyDown, { capture: true });
  const stopWatchingViewport = viewport.onResize(onViewportResize);

  return {
    element,
    state: () => state,
    text: () => serializeNoteText(state.note),
    select,
    focus: () => startEditing(false),
    destroy: () => {
      detachInput();
      clearTimeout(settleTimer);
      container.removeEventListener("pointerdown", onPointerDown);
      container.removeEventListener("pointercancel", onPointerCancel);
      element.removeEventListener("click", onClick);
      element.removeEventListener("focus", onFocus);
      element.removeEventListener("blur", onBlur);
      document.removeEventListener("keydown", onKeyDown, { capture: true });
      stopWatchingViewport();
      caret.destroy();
      editButton.destroy();
      container.remove();
    },
  };
};

/** Whether typing into `element` would edit it. */
const isEditable = (element: Element | null): boolean =>
  element instanceof HTMLInputElement ||
  element instanceof HTMLTextAreaElement ||
  (element instanceof HTMLElement && element.isContentEditable);
