import { type RefObject, useCallback, useSyncExternalStore } from "react";
import { inPhoneLayout } from "../shell/phone-layout.ts";

/** Narrower than this, a day of a month has no room for a title. */
const NARROW = 620;

/** What there is room for as it is drawn first, before it can be told. */
const AT_FIRST = 3;

/** The room in the days of a month laid out in `grid`, in one number: the lines of tasks a day has; -1 where it has none, being too narrow. */
const roomIn = (grid: HTMLElement | null): number => {
  if (inPhoneLayout()) return -1;
  if (grid === null) return AT_FIRST;
  if (grid.clientWidth < NARROW) return -1;
  const tasks = grid.querySelector(".month-day-tasks");
  // Narrow until now: they are drawn next.
  if (tasks === null) return AT_FIRST;
  const line = Number.parseFloat(getComputedStyle(grid).getPropertyValue("--month-line"));
  return Math.max(1, Math.floor(tasks.clientHeight / line));
};

/**
 * Whether the pane is too narrow for the days of a month in `grid` to have
 * their tasks on them, and how many fit on one, each on a line. The days are
 * as tall as the window leaves, whatever is on them (task-month.css).
 */
export const useMonthRoom = (
  grid: RefObject<HTMLElement | null>,
): { readonly narrow: boolean; readonly lines: number } => {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const resized = new ResizeObserver(onChange);
      if (grid.current !== null) resized.observe(grid.current);
      return () => resized.disconnect();
    },
    [grid],
  );
  const room = useSyncExternalStore(subscribe, () => roomIn(grid.current));
  return { narrow: room < 0, lines: Math.max(1, room) };
};
