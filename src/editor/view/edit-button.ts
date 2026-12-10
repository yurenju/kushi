import type { CaretRect } from "./caret.ts";

export const EDIT_BUTTON_CLASS = "kushi-edit-button";

/** A pen, 16px grid, drawn like the rest of the icons: 1.5 stroke, round ends. */
const PEN_ICON =
  '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.5 2.5l3 3L6 13H3v-3z"/><path d="M9 4l3 3"/></svg>';

/**
 * The "✎ 編輯" button under a caret placed by a finger tap. Tapping it
 * brings up the keyboard; until then the note is only being read.
 */
export type EditButton = {
  /** Shows the button below the caret at `rect`, or hides it. */
  readonly update: (rect: CaretRect | undefined) => void;
  readonly destroy: () => void;
};

export const createEditButton = (container: HTMLElement, onActivate: () => void): EditButton => {
  const button = document.createElement("button");
  button.type = "button";
  button.className = EDIT_BUTTON_CLASS;
  button.ariaLabel = "編輯";
  button.hidden = true;
  const face = document.createElement("span");
  face.className = `${EDIT_BUTTON_CLASS}-face`;
  face.innerHTML = PEN_ICON;
  face.append("編輯");
  button.append(face);
  container.append(button);
  button.addEventListener("click", onActivate);

  const update = (rect: CaretRect | undefined) => {
    if (rect === undefined) {
      button.hidden = true;
      return;
    }
    button.hidden = false;
    const origin = container.getBoundingClientRect();
    const width = button.offsetWidth;
    // Centred under the caret, kept inside the text column.
    const centred = rect.left - origin.left - width / 2;
    const left = Math.min(Math.max(centred, 0), Math.max(origin.width - width, 0));
    button.style.translate = `${left}px ${rect.top + rect.height - origin.top}px`;
  };

  return {
    update,
    destroy: () => {
      button.removeEventListener("click", onActivate);
      button.remove();
    },
  };
};
