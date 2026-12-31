/**
 * What an element looks like now, to be seen on its way out (動態 in
 * docs/design-system.md): the element itself goes at once, with whatever its
 * going does, and its picture can be neither clicked, reached with the
 * keyboard nor read out.
 */

/** Set on a picture. */
export const LEAVING_ATTRIBUTE = "data-leaving";

/** What tells one element from another, for code that looks for it: not for a picture to have. */
const IDENTITY = ["id", "name", "for", "autofocus", "open", "data-entry-path"];

/** A picture of `element`, on no page yet, with what is in it but for what `leavesOut` says. */
export const pictureOf = (
  element: HTMLElement,
  leavesOut: (child: Element) => boolean = () => false,
): HTMLElement => {
  const picture = element.cloneNode(false);
  if (!(picture instanceof HTMLElement)) return element;
  for (const child of element.children) {
    if (!leavesOut(child)) picture.append(child.cloneNode(true));
  }
  for (const each of [picture, ...picture.querySelectorAll("*")]) {
    for (const name of IDENTITY) each.removeAttribute(name);
  }
  picture.inert = true;
  picture.ariaHidden = "true";
  picture.setAttribute(LEAVING_ATTRIBUTE, "");
  return picture;
};
