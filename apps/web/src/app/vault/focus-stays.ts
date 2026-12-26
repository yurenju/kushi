/**
 * Whether the focus is on a row of the note list or the file tree: what
 * opens then without the person opening it, as after deleting the note
 * open, is not to take it (`focusStays` of `Panes.change`).
 */
export const focusIsOnRow = (): boolean =>
  document.activeElement?.closest("[data-note-path], [data-entry-path]") != null;
