import type { ReactNode } from "react";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import { localDay } from "@kushi/core/core/tasks/index.ts";
import { useToday } from "../tasks/use-today.ts";
import { DayLink, useOpenDay } from "../vault/day-link.tsx";

/** A link to today, whichever day that is by now (`DayLink`). */
export const TodayLink = (props: {
  readonly clock: Clock;
  readonly className: string;
  readonly "aria-label"?: string;
  readonly children: ReactNode;
}) => {
  const { clock, ...rest } = props;
  return <DayLink day={useToday(clock)} {...rest} />;
};

/** What the command 今天 does: opens the day it is as it runs, as `TodayLink` does. */
export const useOpenToday = (clock: Clock): (() => void) => {
  const openDay = useOpenDay();
  return () => openDay(localDay(clock.now()));
};
