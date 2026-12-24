import { parseNoteText } from "@kushi/core/editor/core/index.ts";
import { renderNote } from "./render.ts";

/**
 * Draws `text` into `root` as the editor shows it, only to be read: no
 * caret, no editing, and links and boxes that do nothing when pressed.
 */
export const showNote = (root: HTMLElement, text: string): void => {
  root.classList.add("kushi-editor-text");
  renderNote(root, parseNoteText(text));
};
