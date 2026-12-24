import { useEffect, useState } from "react";
import type { Clock } from "@kushi/core/core/saving/index.ts";

const MINUTE_MS = 60_000;

/**
 * The time now, for what is told by it (`shown`): read again whenever that
 * changes, and as each minute of the clock starts, so the times on screen
 * and, at midnight, the days keep up.
 */
export const useNow = (clock: Clock, shown: unknown): Date => {
  const [read, setRead] = useState(() => ({ shown, now: clock.now() }));
  if (read.shown !== shown) setRead({ shown, now: clock.now() });
  useEffect(() => {
    let cancel: () => void;
    const waitForNextMinute = () => {
      cancel = clock.after(MINUTE_MS - (clock.now().getTime() % MINUTE_MS), () => {
        setRead((last) => ({ ...last, now: clock.now() }));
        waitForNextMinute();
      });
    };
    waitForNextMinute();
    return () => cancel();
  }, [clock]);
  return read.now;
};
