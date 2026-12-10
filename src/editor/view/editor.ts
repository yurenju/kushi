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
  headingLineStart,
  headingMarkEnd,
  isCollapsed,
  lineText,
  type Position,
  type Selection,
  selectAll,
  selectedText,
  serializeNoteText,
  setSelection,
  stepInHeadingMark,
} from "../core/index.ts";
import { createCaret } from "./caret.ts";
import { type Composition, endComposition, startComposition } from "./composition.ts";
import { onSameRow, readDomSelection, writeDomSelection } from "./dom-position.ts";
import { attachInput, type Motion } from "./input.ts";
import { renderChange, renderNote, showHeadingSource } from "./render.ts";

export type EditorView = {
  /** The contenteditable element; each child draws one line of the note. */
  readonly element: HTMLElement;
  readonly state: () => EditorState;
  /** The note's raw text. */
  readonly text: () => string;
  /** Moves the selection, in the model and on screen. */
  readonly select: (selection: Selection) => void;
  readonly focus: () => void;
  readonly destroy: () => void;
};

/**
 * Mounts an editor for `text` inside `host`. The model is the only source
 * of truth: input becomes commands, commands change the model, and only the
 * lines a command touched are redrawn.
 */
export const mountEditor = (host: HTMLElement, text: string): EditorView => {
  let state = createState(text);

  const container = document.createElement("div");
  container.className = "kushi-editor";
  const element = document.createElement("div");
  element.className = "kushi-editor-text";
  element.contentEditable = "true";
  element.spellcheck = false;
  element.role = "textbox";
  element.ariaMultiLine = "true";
  element.translate = false;
  container.append(element);
  host.append(container);
  renderNote(element, state.note);
  const caret = createCaret(container, element);

  const select = (selection: Selection) => {
    state = setSelection(state, selection);
    writeDomSelection(element, state.selection);
    selectionMoved();
  };

  /** Redraws what depends on where the caret is. */
  const selectionMoved = () => {
    showHeadingSource(element, state.note, state.selection);
    caret.update();
  };

  const applyAndRender = (command: Command, range: Selection | undefined) => {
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

  /**
   * Where a caret move ends when the editor makes it itself: into or inside
   * a heading's mark, where every column is one stop, and Home on a
   * heading's first visual row. Undefined leaves the move to the browser.
   */
  const motionTarget = (motion: Motion, selection: Selection): Position | undefined => {
    const { focus } = selection;
    if (motion === "lineStart") {
      const focusLine = lineText(state.note, focus.line);
      const markEnd = headingMarkEnd(focusLine);
      if (markEnd === undefined) return undefined;
      if (focus.column > markEnd && !onSameRow(element, focus, { ...focus, column: markEnd })) {
        return undefined;
      }
      const column = headingLineStart(focusLine, focus.column);
      return column === undefined ? undefined : { ...focus, column };
    }
    return stepInHeadingMark(state.note, focus, motion === "left" ? "backward" : "forward");
  };

  const onMotion = (motion: Motion, extend: boolean): boolean => {
    const { selection } = syncedState();
    // Without Shift, the browser collapses a selection to one of its ends.
    if (motion !== "lineStart" && !extend && !isCollapsed(selection)) return false;
    const target = motionTarget(motion, selection);
    if (target === undefined) return false;
    select(
      extend ? { anchor: selection.anchor, focus: target } : caretAt(target.line, target.column),
    );
    return true;
  };

  // While composing, the browser edits the DOM and nothing is redrawn, so
  // the IME's candidate window stays put; the model catches up at the end.
  let composition: Composition | undefined;

  const detachInput = attachInput(element, {
    onCommand: applyAndRender,
    selectedText: () => selectedText(syncedState()),
    onSelectAll: () => select(selectAll(state).selection),
    onMotion,
    onDragPastHanging: (position) => {
      const { anchor, focus } = syncedState().selection;
      if (focus.line === position.line && focus.column === position.column) return;
      select({ anchor, focus: position });
    },
    onMarkerPress: (position, extend) => {
      const { anchor } = syncedState().selection;
      element.focus({ preventScroll: true });
      select(extend ? { anchor, focus: position } : caretAt(position.line, position.column));
    },
    onSelectionChange: () => {
      if (composition === undefined) {
        state = syncedState();
        selectionMoved();
      } else {
        caret.update();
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
  const onFocusChange = () => caret.update();
  element.addEventListener("focus", onFocusChange);
  element.addEventListener("blur", onFocusChange);

  return {
    element,
    state: () => state,
    text: () => serializeNoteText(state.note),
    select,
    focus: () => {
      element.focus();
      select(state.selection);
    },
    destroy: () => {
      detachInput();
      element.removeEventListener("focus", onFocusChange);
      element.removeEventListener("blur", onFocusChange);
      caret.destroy();
      container.remove();
    },
  };
};
