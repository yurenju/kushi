import type { RouterHistory } from "@tanstack/react-router";

/** Set in the state of a history entry the app went to while the person was in the sidebar's list or tree. */
const FOCUS_STAYS = "kushiFocusStays";

/**
 * The history state to go to another page with when it is not the person who
 * goes there, as after deleting the note open: with the focus on a row of
 * the note list or the file tree, an editor that comes is not to take it.
 */
export const focusStaysOnRow = (): Record<string, boolean> =>
  document.activeElement?.closest("[data-note-path], [data-entry-path]") == null
    ? {}
    : { [FOCUS_STAYS]: true };

/** Whether the page shown now was gone to that way. */
export const doesFocusStay = (history: RouterHistory): boolean =>
  Reflect.get(history.location.state, FOCUS_STAYS) === true;
