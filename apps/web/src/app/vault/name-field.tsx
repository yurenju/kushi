/** Text at the top of a note that is typed over where it stands, with no box around it: its name, its title. */
import type { RefObject } from "react";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { isCompositionEvent } from "../../editor/view/index.ts";
import { dragsFile } from "../canvas/drags-file.ts";
import { onlyAway } from "../shell/box-dialog.ts";

/** Puts the selection in `element`: all of its text, or a caret at its end. */
export const selectIn = (element: HTMLElement, all: boolean) => {
  const range = document.createRange();
  range.selectNodeContents(element);
  if (!all) range.collapse(false);
  const selection = getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
};

/** Puts the caret in `element` where a click at `x`, `y` in the window would, or at the end of its text. */
const placeCaretIn = (element: HTMLElement, x: number, y: number) => {
  const at =
    "caretPositionFromPoint" in document ? document.caretPositionFromPoint(x, y) : undefined;
  if (at !== null && at !== undefined && element.contains(at.offsetNode)) {
    getSelection()?.collapse(at.offsetNode, at.offset);
  } else selectIn(element, false);
};

/**
 * The text is the browser's to edit: React never draws it. Who shows the
 * field sets its `textContent`, only when that differs, as setting it takes
 * the selection in it away.
 */
export const NameField = (props: {
  readonly ref: RefObject<HTMLSpanElement | null>;
  /** Of the note, which can be dragged by its name. */
  readonly path: NotePath;
  readonly label: string;
  /** Called on a press while it cannot be typed in; undefined while it can. */
  readonly onPressedOff?: (() => void) | undefined;
  /** The id of what says why it cannot be what is typed; undefined while it can. */
  readonly problemId?: string | undefined;
  /** What it holds changed; `composing` while an input method has not done with it. */
  readonly onTyped: (text: string, composing: boolean) => void;
  /** Typing in it ends: by Enter (or ↓), or by leaving it. */
  readonly onEnd: (by: "enter" | "leaving") => void;
  readonly onEscape: () => void;
}) => {
  const { ref: field, path, onPressedOff, problemId, onTyped, onEnd } = props;
  return (
    <span
      ref={field}
      className="note-name-field"
      role="textbox"
      aria-label={props.label}
      aria-invalid={problemId !== undefined}
      aria-describedby={problemId}
      contentEditable={onPressedOff === undefined ? "plaintext-only" : false}
      suppressContentEditableWarning
      spellCheck={false}
      translate="no"
      {...dragsFile(path)}
      onClick={({ clientX, clientY }) => {
        if (onPressedOff !== undefined) onPressedOff();
        else if (field.current !== null && field.current !== document.activeElement) {
          // The press did not focus it, as a drag onto a canvas could have come of it (file-drag.ts).
          field.current.focus();
          placeCaretIn(field.current, clientX, clientY);
        }
      }}
      onInput={({ currentTarget, nativeEvent }) =>
        onTyped(
          currentTarget.textContent,
          nativeEvent instanceof InputEvent && nativeEvent.isComposing,
        )
      }
      onCompositionStart={(event) => onTyped(event.currentTarget.textContent, true)}
      // Not every browser has an input after it.
      onCompositionEnd={(event) => onTyped(event.currentTarget.textContent, false)}
      onKeyDown={(event) => {
        // An input method's Enter picks a candidate; it does not end the name.
        if (isCompositionEvent(event.nativeEvent)) return;
        if (event.key === "Enter" || (event.key === "ArrowDown" && !event.shiftKey)) {
          event.preventDefault();
          onEnd("enter");
        } else if (event.key === "Escape") {
          event.preventDefault();
          props.onEscape();
        }
      }}
      onPaste={(event) => {
        // One line: a pasted line break would be a name with one in it.
        event.preventDefault();
        const text = event.clipboardData.getData("text/plain").replaceAll(/\s*\n\s*/g, " ");
        document.execCommand("insertText", false, text);
      }}
      onBlur={(event) => {
        if (!onlyAway(event)) onEnd("leaving");
      }}
    />
  );
};
