/**
 * Has a shortcut do `go` to what is under any dialog or menu: not from under
 * a modal dialog, where something may be half typed or asked, and an open
 * menu closes, as it would lie over the page.
 */
export const underNoDialog = (go: () => void): void => {
  if (document.querySelector("dialog:modal") !== null) return;
  for (const menu of document.querySelectorAll<HTMLElement>("[popover=auto]:popover-open")) {
    menu.hidePopover();
  }
  go();
};

/**
 * Has a shortcut that leads to another page do `go`, as a click on its link
 * would, or closes one, `underNoDialog`. A field being typed in is left
 * first, so that a name half typed is renamed: taken off the page with the
 * focus in it, it would tell of nothing. The editor keeps the focus, for
 * when `go` leads to where it is already.
 */
export const leavePage = (go: () => void): void =>
  underNoDialog(() => {
    const { activeElement } = document;
    if (activeElement instanceof HTMLElement && !activeElement.matches(".kushi-editor-text")) {
      activeElement.blur();
    }
    go();
  });
