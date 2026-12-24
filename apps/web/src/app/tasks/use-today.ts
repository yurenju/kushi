import { useCallback, useSyncExternalStore } from "react";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import { type Day, localDay, nextMidnight } from "@kushi/core/core/tasks/index.ts";

/**
 * Calls `onChange` whenever the local day may have changed: at midnight, and
 * when the person comes back, since a timer waits while the tab or the
 * device sleeps and the time zone may have changed. Returns a function that
 * stops it.
 */
export const watchToday = (clock: Clock, onChange: () => void): (() => void) => {
  let cancel = () => {};
  const wait = () => {
    cancel();
    const now = clock.now();
    cancel = clock.after(nextMidnight(now).getTime() - now.getTime(), check);
  };
  const check = () => {
    wait();
    onChange();
  };
  wait();
  window.addEventListener("focus", check);
  document.addEventListener("visibilitychange", check);
  return () => {
    cancel();
    window.removeEventListener("focus", check);
    document.removeEventListener("visibilitychange", check);
  };
};

/** The local day it is, kept up to date for as long as it is shown (`watchToday`). */
export const useToday = (clock: Clock): Day => {
  const subscribe = useCallback((onChange: () => void) => watchToday(clock, onChange), [clock]);
  return useSyncExternalStore(subscribe, () => localDay(clock.now()));
};
