/** Puts the caret, or what was selected, back in what had the focus. */
export type SelectAgain = () => void;

/** How to put back the selection there is now in `element`, which has the focus. */
export const selectionIn = (element: HTMLElement): SelectAgain | undefined => {
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    const { selectionStart, selectionEnd, selectionDirection } = element;
    // Not a field with a caret: a checkbox, a date.
    if (selectionStart === null) return undefined;
    // Chromium, closing the dialog, gives a field the focus but no caret until it is set.
    return () =>
      element.setSelectionRange(selectionStart, selectionEnd, selectionDirection ?? undefined);
  }
  const selection = getSelection();
  if (!element.isContentEditable || selection === null || selection.rangeCount === 0) {
    return undefined;
  }
  const range = selection.getRangeAt(0).cloneRange();
  // Firefox has moved it to where the mouse went down by the time `element` loses the focus.
  if (!element.contains(range.commonAncestorContainer)) return undefined;
  const text = element.textContent;
  return () => {
    // Changed meanwhile, from another device say: the range may be anywhere.
    if (element.textContent !== text) return;
    selection.removeAllRanges();
    selection.addRange(range);
  };
};
