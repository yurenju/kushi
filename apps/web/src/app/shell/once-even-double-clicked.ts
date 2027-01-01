import type { MouseEvent } from "react";

/**
 * Has a button do `run` once for a double click: its second press would
 * take the focus from the new note's name, and its second click would make
 * another note.
 */
export const onceEvenDoubleClicked = (run: () => void) => ({
  onMouseDown: (event: MouseEvent) => {
    if (event.detail > 1) event.preventDefault();
  },
  onClick: (event: MouseEvent) => {
    if (event.detail <= 1) run();
  },
});
