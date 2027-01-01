import type { ReactNode } from "react";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import { inUse, type PaneItem, shownIn } from "@kushi/core/core/panes/index.ts";
import { monthOf } from "@kushi/core/core/daily-notes/index.ts";
import {
  type Day,
  isDay,
  localDay,
  weekStart,
  type WeekStartsOn,
} from "@kushi/core/core/tasks/index.ts";
import { useOpening, usePaneLayout, usePanes } from "../panes/panes.tsx";
import { useSettingsShown, useVaultSettings } from "../settings/vault-settings.ts";
import { useToday } from "../tasks/use-today.ts";
import { DayLink, useOpenDay } from "../vault/day-link.tsx";

const isWeekOf = (item: PaneItem, day: Day, startsOn: WeekStartsOn): boolean =>
  item.kind === "week" &&
  isDay(item.day) &&
  weekStart(item.day, startsOn) === weekStart(day, startsOn);

const isMonthOf = (item: PaneItem, day: Day): boolean =>
  item.kind === "month" && item.month === monthOf(day);

/**
 * A link to today, whichever day that is by now (`DayLink`). It is the
 * current item while the pane in use shows today, or the week or the month
 * that is in.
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
  const { weekStartsOn } = useSettingsShown();
  const isIn = isWeekOf(item, today, weekStartsOn) || isMonthOf(item, today);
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
  const settings = useVaultSettings();
  return () => {
    const day = localDay(clock.now());
    const { weekStartsOn } = settings.getSnapshot();
    if (isWeekOf(shownIn(inUse(panes.now())), day, weekStartsOn)) return;
    opening.open({ kind: "week", day });
  };
};

/** What the command 一個月 does, as `useOpenThisWeek`. */
export const useOpenThisMonth = (clock: Clock): (() => void) => {
  const panes = usePanes();
  const opening = useOpening();
  return () => {
    const day = localDay(clock.now());
    if (isMonthOf(shownIn(inUse(panes.now())), day)) return;
    opening.open({ kind: "month", month: monthOf(day) });
  };
};
