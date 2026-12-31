/**
 * What floats over the page as it goes (動態 in docs/design-system.md): it is
 * closed at once, with the focus and all that follows, and a picture of it is
 * seen to go. How it comes is in motion.css, as are the names used here.
 */
import { type RefCallback, useCallback, useEffect } from "react";
import { move, wantsLessMotion } from "../../lib/motion.ts";
import { LEAVING_ATTRIBUTE, type Picture, pictureOf } from "../../lib/picture.ts";

const SHEET = ".bottom-sheet";
const DIALOG = ":is(.dialog, .task-dialog):not(.quick-switcher)";
const MENU = ':is(.menu, .sync-details, .event-card, .version-panel):not([popover="manual"])';

/** How far a dialog or a notice goes as it fades, and a menu: --space-2 and --space-1. */
const FAR = 8;
const NEAR = 4;

/** When each was shown, in the time of the page's frames. */
const shownAt = new WeakMap<Element, CSSNumberish | null>();
const now = () => document.timeline.currentTime;

const opacityOf = (element: Element, pseudo?: string): number => {
  const opacity = Number.parseFloat(getComputedStyle(element, pseudo).opacity);
  return Number.isNaN(opacity) ? 1 : opacity;
};

/** The picture of `element` as it is seen now, right where it is. */
const pictureInPlace = (element: HTMLElement): Picture => {
  const { left, top, width, height } = element.getBoundingClientRect();
  // The notices in a dialog are on the page under it too, and stay there.
  const taken = pictureOf(element, (inside) => inside.matches(".notice-area"));
  const { picture } = taken;
  Object.assign(picture.style, {
    position: "fixed",
    inset: "auto",
    left: `${left}px`,
    top: `${top}px`,
    boxSizing: "border-box",
    width: `${width}px`,
    height: `${height}px`,
    maxWidth: "none",
    maxHeight: "none",
    margin: "0",
    translate: "none",
    transition: "none",
  });
  picture.style.setProperty("position-area", "none");
  picture.style.setProperty("position-try-fallbacks", "none");
  element.after(picture);
  return taken;
};

/** How something goes: `by` px down, and whether it fades, which a sheet does not as it leaves the window. */
type Going = { readonly by: number; readonly fades: boolean };

/** Has `picture`, on the page, be seen to go from how `element` is seen now; what is returned starts it. */
const going = (element: HTMLElement, { by, fades }: Going) => {
  const opacity = opacityOf(element);
  const scrim = opacityOf(element, "::backdrop");
  const { picture, scrollAlike } = pictureInPlace(element);
  const start = () => {
    scrollAlike();
    const from = { translate: "0 0", ...(fades ? { opacity } : {}) };
    const to = { translate: `0 ${by}px`, ...(fades ? { opacity: 0 } : {}) };
    move(picture, [from, to], "close").addEventListener("finish", () => picture.remove());
  };
  return {
    start,
    /** The same, over the page and with its scrim, as `element` was. */
    startOnTop: () => {
      // What it is in may be gone too by now.
      if (!picture.isConnected) return;
      picture.showPopover();
      start();
      move(picture, [{ opacity: scrim }, { opacity: 0 }], "close", "::backdrop");
    },
    picture,
  };
};

/** What opened `menu`, told of as it shows (`event`) or by the button's own attributes; null where neither says. */
const openerOf = (menu: Element, event: ToggleEvent): Element | null => {
  if ("source" in event && event.source instanceof Element) return event.source;
  if (menu.id === "") return null;
  return document.querySelector(`:is([commandfor="${menu.id}"], [popovertarget="${menu.id}"])`);
};

const onBeforeToggle = (event: ToggleEvent): void => {
  const { target } = event;
  if (!(target instanceof HTMLElement) || target.hasAttribute(LEAVING_ATTRIBUTE)) return;
  const isMenu = target.matches(MENU);
  if (!isMenu && !target.matches(`${SHEET}, ${DIALOG}`)) return;
  if (event.newState === "open") {
    shownAt.set(target, now());
    if (!isMenu) return;
    target.removeAttribute("data-above");
    const opener = openerOf(target, event);
    if (opener === null) return;
    // Once it has its place, before it is drawn.
    requestAnimationFrame(() => {
      const isAbove = target.getBoundingClientRect().bottom <= opener.getBoundingClientRect().top;
      target.toggleAttribute("data-above", isAbove);
    });
    return;
  }
  // Not drawn yet: there is nothing to be seen going.
  if (wantsLessMotion() || shownAt.get(target) === now()) return;
  goOnTop(target);
};

/** Has `element`, a menu, a dialog or a sheet, be seen to go; it is still shown. */
const goOnTop = (element: HTMLElement): void => {
  const isMenu = element.matches(MENU);
  const { picture, startOnTop } = going(
    element,
    element.matches(SHEET)
      ? { by: innerHeight - element.getBoundingClientRect().top, fades: false }
      : { by: isMenu ? (element.hasAttribute("data-above") ? NEAR : -NEAR) : FAR, fades: true },
  );
  picture.popover = "manual";
  // No popover can be shown while another is being hidden. A dialog's picture is there
  // at once, under what opens next.
  if (isMenu) requestAnimationFrame(startOnTop);
  else startOnTop();
};

/** Has menus, dialogs and Bottom Sheets be seen to go, wherever they are on the page. */
export const useFloatingMotion = (): void => {
  useEffect(() => {
    // It does not bubble.
    document.addEventListener("beforetoggle", onBeforeToggle, true);
    return () => document.removeEventListener("beforetoggle", onBeforeToggle, true);
  }, []);
};

/**
 * For the `ref` of a notice, or of a dialog that is taken from the page still
 * open, which the browser tells nobody of: it is then seen to go.
 */
export const useSeenToGo = (): RefCallback<HTMLElement> =>
  useCallback((element: HTMLElement | null) => {
    if (element === null) return undefined;
    const since = now();
    // React runs this while the element is still on the page.
    return () => {
      if (wantsLessMotion() || since === now()) return;
      if (element.matches(DIALOG)) goOnTop(element);
      else going(element, { by: FAR, fades: true }).start();
    };
  }, []);
