import type { ReactNode } from "react";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import { inUse, shownIn } from "@kushi/core/core/panes/index.ts";
import { isDay, localDay, weekStart } from "@kushi/core/core/tasks/index.ts";
import { useOpening, usePaneLayout, usePanes } from "../panes/panes.tsx";
import { useToday } from "../tasks/use-today.ts";
import { DayLink, useOpenDay } from "../vault/day-link.tsx";

/**
 * A link to today, whichever day that is by now (`DayLink`). It is the
 * current item while the pane in use shows today, or the week that is in.
 */
export const TodayLink = (props: {
  readonly clock: Clock;
  readonly className: string;
  readonly "aria-label"?: string;
  readonly children: ReactNode;
}) => {
  const { clock, ...rest } = props;
  const today = useToday(clock);
  const item = shownIn(inUse(usePaneLayout().layout));
  const isIn = item.kind === "week" && isDay(item.day) && weekStart(item.day) === weekStart(today);
  return <DayLink day={today} {...rest} {...(isIn ? { "aria-current": "page" } : {})} />;
};

/** What the command 今天 does: opens the day it is as it runs, as `TodayLink` does. */
export const useOpenToday = (clock: Clock): (() => void) => {
  const openDay = useOpenDay();
  return () => openDay(localDay(clock.now()));
};

/** What the command 一週 does: opens the week it is as it runs, where that is not shown already. */
export const useOpenThisWeek = (clock: Clock): (() => void) => {
  const panes = usePanes();
  const opening = useOpening();
  return () => {
    const day = localDay(clock.now());
    const shown = shownIn(inUse(panes.now()));
    if (shown.kind === "week" && isDay(shown.day) && weekStart(shown.day) === weekStart(day))
      return;
    opening.open({ kind: "week", day });
  };
};
