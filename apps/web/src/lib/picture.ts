/**
 * What an element looks like now, to be seen on its way out (動態 in
 * docs/design-system.md): the element itself goes at once, with whatever its
 * going does, and its picture can be neither clicked, reached with the
 * keyboard nor read out.
 */

import { panic } from "@kushi/core/lib/result/index.ts";

/** Set on a picture. */
export const LEAVING_ATTRIBUTE = "data-leaving";

/** What tells one element from another, for code that looks for it: not for a picture to have. */
const IDENTITY = ["id", "name", "for", "autofocus", "open", "data-entry-path"];

export type Picture = {
  /** On no page yet. */
  readonly picture: HTMLElement;
  /** Scrolls it, and what is in it, to where the original was; once it is drawn. */
  readonly scrollAlike: () => void;
};

/** A picture of `element`, with what is in it but for what `leavesOut` says, however deep. */
export const pictureOf = (
  element: HTMLElement,
  leavesOut: (inside: Element) => boolean = () => false,
): Picture => {
  const scrolled: (() => void)[] = [];
  const copyOf = (original: Node): Node => {
    const copy = original.cloneNode(false);
    for (const child of original.childNodes) {
      if (!(child instanceof Element && leavesOut(child))) copy.appendChild(copyOf(child));
    }
    if (original instanceof Element && copy instanceof Element) {
      for (const name of IDENTITY) copy.removeAttribute(name);
      const { scrollTop: top, scrollLeft: left } = original;
      if (top !== 0 || left !== 0) scrolled.push(() => copy.scrollTo({ top, left }));
    }
    // Which one is chosen is not copied with it.
    if (original instanceof HTMLSelectElement && copy instanceof HTMLSelectElement) {
      copy.selectedIndex = original.selectedIndex;
    }
    return copy;
  };
  const picture = copyOf(element);
  if (!(picture instanceof HTMLElement)) return panic("the copy of an element is one");
  picture.inert = true;
  picture.ariaHidden = "true";
  picture.setAttribute(LEAVING_ATTRIBUTE, "");
  return {
    picture,
    scrollAlike: () => {
      for (const scroll of scrolled) scroll();
    },
  };
};
