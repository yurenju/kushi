import { useEffect } from "react";

/** How long after the last of its scrolling a scrollbar still shows. */
const SHOWN_AFTER_MS = 900;

/**
 * Has `data-scrolling` on what scrolls, for as long as it does and a moment
 * after: its scrollbar then shows without the pointer over it
 * (styles/scrollbars.css), so scrolling with the keys is seen too.
 */
export const useScrollingMarks = (): void => {
  useEffect(() => {
    const timers = new Map<Element, ReturnType<typeof setTimeout>>();
    const stopped = (element: Element) => {
      clearTimeout(timers.get(element));
      timers.delete(element);
      element.removeAttribute("data-scrolling");
    };
    const onScroll = ({ target }: Event) => {
      // The window's scrolling is told of the document.
      const element = target instanceof Element ? target : document.documentElement;
      clearTimeout(timers.get(element));
      timers.set(
        element,
        setTimeout(() => stopped(element), SHOWN_AFTER_MS),
      );
      if (!element.hasAttribute("data-scrolling")) element.setAttribute("data-scrolling", "");
    };
    // Scrolling does not bubble, so it is heard on the way down.
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => {
      document.removeEventListener("scroll", onScroll, { capture: true });
      for (const element of [...timers.keys()]) stopped(element);
    };
  }, []);
};
