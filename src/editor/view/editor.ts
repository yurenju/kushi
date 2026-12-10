import "./editor.css";
import {
  applyCommand,
  type Command,
  createState,
  type EditorState,
  lineCount,
  lineText,
  type Selection,
  selectedText,
  serializeDocument,
  setSelection,
} from "../core/index.ts";
import { createCaret } from "./caret.ts";
import { type Composition, endComposition, startComposition } from "./composition.ts";
import { readDomSelection, writeDomSelection } from "./dom-position.ts";
import { attachInput } from "./input.ts";
import { renderChange, renderDocument, showHeadingSource } from "./render.ts";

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
  renderDocument(element, state.doc);
  const caret = createCaret(container, element);

  const select = (selection: Selection) => {
    state = setSelection(state, selection);
    writeDomSelection(element, state.selection);
    selectionMoved();
  };

  /** Redraws what depends on where the caret is. */
  const selectionMoved = () => {
    showHeadingSource(element, state.doc, state.selection);
    caret.update();
  };

  const run = (command: Command, range: Selection | undefined) => {
    const target = range === undefined ? syncedState() : setSelection(state, range);
    const edit = applyCommand(target, command);
    state = edit.state;
    renderChange(element, state.doc, edit.change);
    writeDomSelection(element, state.selection);
    selectionMoved();
  };

  /** The state with the selection the DOM has now, which the browser may have moved. */
  const syncedState = (): EditorState => {
    const selection = readDomSelection(element);
    return selection === undefined ? state : setSelection(state, selection);
  };

  // While composing, the browser edits the DOM and nothing is redrawn, so
  // the IME's candidate window stays put; the model catches up at the end.
  let composition: Composition | undefined;

  const detachInput = attachInput(element, {
    onCommand: run,
    selectedText: () => selectedText(syncedState()),
    onSelectAll: () => {
      const last = lineCount(state.doc) - 1;
      select({
        anchor: { line: 0, column: 0 },
        focus: { line: last, column: lineText(state.doc, last).length },
      });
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
      renderChange(element, state.doc, ended.redraw);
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
    text: () => serializeDocument(state.doc),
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
