import { notAway, scrolledBy } from "@kushi/core/core/phone/index.ts";
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";

/** How long after the last of a scroll the page still scrolls by the person: a flick goes on with no finger down. */
const SCROLLS_ON_MS = 200;

/**
 * Whether what is around a text being read goes away (沉浸 in
 * docs/design-system.md), while `active`: as the person scrolls down in
 * `area`, and comes back (`scrolledBy`). The page scrolled by the app, to
 * where it was left or to a heading, does not have it go. Another `page` begins
 * with it there. Also returns how a tap has it go or come back, and how to
 * bring it back.
 */
export const useReadingAway = (
  area: RefObject<HTMLElement | null>,
  active: boolean,
  page: unknown,
): { readonly away: boolean; readonly toggle: () => void; readonly bringBack: () => void } => {
  /** The page it is away on. */
  const [awayOn, setAwayOn] = useState<unknown>(undefined);
  const now = useRef(notAway(0));
  const put = useCallback(
    (next: boolean) => {
      now.current = { away: next, turnedAt: window.scrollY };
      setAwayOn(next ? page : undefined);
    },
    [page],
  );
  const toggle = useCallback(() => put(!now.current.away), [put]);
  const bringBack = useCallback(() => put(false), [put]);

  useEffect(() => {
    const element = area.current;
    if (element === null || !active) return undefined;
    let scrolling: ReturnType<typeof setTimeout> | undefined;
    const byPerson = () => {
      clearTimeout(scrolling);
      scrolling = setTimeout(() => {
        scrolling = undefined;
      }, SCROLLS_ON_MS);
    };
    const onScroll = () => {
      const top = window.scrollY;
      const end = document.documentElement.scrollHeight - window.innerHeight;
      // Not by the person, it only comes back at an edge: an iPhone goes to the top for a tap on its status bar.
      const last = scrolling === undefined ? { ...now.current, turnedAt: top } : now.current;
      if (scrolling !== undefined) byPerson();
      now.current = scrolledBy(last, { top, end });
      setAwayOn(now.current.away ? page : undefined);
    };
    element.addEventListener("touchmove", byPerson, { passive: true });
    element.addEventListener("wheel", byPerson, { passive: true });
    element.addEventListener("keydown", byPerson);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      clearTimeout(scrolling);
      element.removeEventListener("touchmove", byPerson);
      element.removeEventListener("wheel", byPerson);
      element.removeEventListener("keydown", byPerson);
      window.removeEventListener("scroll", onScroll);
      put(false);
    };
  }, [area, active, page, put]);

  return { away: active && page !== undefined && awayOn === page, toggle, bringBack };
};
