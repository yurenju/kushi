/**
 * What a pane (窗格) scrolls in, and what has scrolled away in it. On a
 * computer each pane scrolls by itself; in the phone layout, and on paper,
 * the window does, so that a phone's browser puts its own bars away
 * (shell.css has it so).
 */
import {
  createContext,
  type RefObject,
  useContext,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { wantsLessMotion } from "../../lib/motion.ts";
import { inPhoneLayout, usePhoneLayout } from "../shell/phone-layout.ts";

/** What scrolls the page in `pane` now; undefined for the window. */
export const scrollerOf = (pane: HTMLElement): HTMLElement | undefined =>
  inPhoneLayout() ? undefined : pane;

/** How far the page in `pane` is scrolled. An iPhone's page pulled down past its top is at less than 0. */
const topOf = (pane: HTMLElement): number => scrollerOf(pane)?.scrollTop ?? window.scrollY;

/** Where a page says the name of the file it shows: the note name, or the heading of a file it cannot open. */
const NAME = ".note-name, .main-hint-name";

/** What has scrolled away under a pane's top bar (頂列的內容, AppShell in docs/design-system.md). */
export type PaneScroll = {
  /** The page is scrolled at all. */
  readonly scrolled: boolean;
  /**
   * The file's name on the page is all above the top bar's lower edge, or
   * the page does not say it: a sentence (找不到筆記), a canvas (白板). False until
   * there is a page to tell from.
   */
  readonly nameGone: boolean;
};

const AT_TOP: PaneScroll = { scrolled: false, nameGone: false };

const PaneScrollContext = createContext<PaneScroll>(AT_TOP);
export const PaneScrollProvider = PaneScrollContext.Provider;

/** What has scrolled away in the pane this is in. */
export const usePaneScroll = (): PaneScroll => useContext(PaneScrollContext);

const measure = (pane: HTMLElement, page: HTMLElement, topBar: HTMLElement): PaneScroll => {
  const name = page.querySelector(NAME);
  return {
    scrolled: topOf(pane) > 0,
    nameGone:
      name === null
        ? page.querySelector(".main-hint, .canvas-page") !== null
        : name.getBoundingClientRect().bottom <= topBar.getBoundingClientRect().bottom,
  };
};

/**
 * How far the page (`page`) in `pane` has scrolled under `topBar`: as it
 * scrolls, and as another page, a rename or the pane's size changes what is
 * where. It stays where it was scrolled to as what scrolls becomes another,
 * the width crossing 720px, or another pane is the one a phone shows.
 */
export const useScrollOf = (
  pane: RefObject<HTMLElement | null>,
  page: RefObject<HTMLElement | null>,
  topBar: RefObject<HTMLElement | null>,
  /** Whether the pane is on screen; hidden, it is scrolled nowhere, and is back where it was once it shows again. */
  shown: boolean,
): PaneScroll => {
  const [state, setState] = useState(AT_TOP);
  const phone = usePhoneLayout();
  /** How far it was scrolled last, in the layout then. */
  const top = useRef(0);
  useLayoutEffect(() => {
    const element = pane.current;
    const main = page.current;
    const bar = topBar.current;
    if (!shown || element === null || main === null || bar === null) return undefined;
    if (topOf(element) !== top.current) {
      (scrollerOf(element) ?? window).scrollTo({ top: top.current, behavior: "instant" });
    }
    const update = () => {
      const next = measure(element, main, bar);
      // The same object while nothing changes, so scrolling draws nothing again.
      setState((last) =>
        last.scrolled === next.scrolled && last.nameGone === next.nameGone ? last : next,
      );
    };
    const onScroll = () => {
      // Told as the layout changes, it is not of the person's scrolling.
      if (inPhoneLayout() === phone && element.checkVisibility()) top.current = topOf(element);
      update();
    };
    update();
    // What is on the page changes its height, or, as short as the last, only what is in it.
    const resized = new ResizeObserver(update);
    resized.observe(main);
    resized.observe(bar);
    const replaced = new MutationObserver(update);
    replaced.observe(main, { childList: true });
    element.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      resized.disconnect();
      replaced.disconnect();
      element.removeEventListener("scroll", onScroll);
      window.removeEventListener("scroll", onScroll);
    };
  }, [pane, page, topBar, shown, phone]);
  return state;
};

/** How much of the page is left in sight by the keys that scroll by a page, as browsers do. */
const PAGE = 0.875;
/** What ↑ and ↓ scroll by, in px. */
const LINE = 40;

/** Where `event` scrolls `pane` to; undefined for any other key. */
const keyScrollsTo = (event: KeyboardEvent, pane: HTMLElement): number | undefined => {
  const { scrollTop, clientHeight, scrollHeight } = pane;
  switch (event.key) {
    case "ArrowDown":
      return scrollTop + LINE;
    case "ArrowUp":
      return scrollTop - LINE;
    case "PageDown":
      return scrollTop + PAGE * clientHeight;
    case "PageUp":
      return scrollTop - PAGE * clientHeight;
    case " ":
      return scrollTop + (event.shiftKey ? -PAGE : PAGE) * clientHeight;
    case "Home":
      return 0;
    case "End":
      return scrollHeight;
    default:
      return undefined;
  }
};

/**
 * While nothing on the whole page has the focus, the keys that scroll a page
 * scroll the pane in use, as a browser has them scroll the window.
 */
export const useScrollKeys = (pane: RefObject<HTMLElement | null>, used: boolean): void => {
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    const element = pane.current;
    const scroller = element === null ? undefined : scrollerOf(element);
    if (!used || scroller === undefined || event.defaultPrevented) return;
    if (event.target !== document.body || event.ctrlKey || event.metaKey || event.altKey) return;
    const top = keyScrollsTo(event, scroller);
    if (top === undefined) return;
    event.preventDefault();
    const still = wantsLessMotion();
    scroller.scrollTo({ top, behavior: still ? "instant" : "smooth" });
  });
  useEffect(() => {
    // On the window: after what has keys of its own, a canvas (白板) for one.
    const listener = (event: KeyboardEvent) => onKeyDown(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);
};
