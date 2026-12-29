/** What 一個月 is shown with, in its address and in the pane it is in. */
import { type Month, dayInMonth } from "@kushi/core/core/daily-notes/index.ts";
import type { PaneItem } from "@kushi/core/core/panes/index.ts";
import { type Day, isDay } from "@kushi/core/core/tasks/index.ts";

/** The day chosen in the month, unless it is the one looked at in it anyway (`dayInMonth`). */
export type MonthSearch = { readonly day?: Day };

/** What of `raw`, the search of an address or the params of a pane, is a month's. */
export const monthSearchOf = ({ day }: Readonly<Record<string, unknown>>): MonthSearch =>
  typeof day === "string" && isDay(day) ? { day } : {};

/** `month` with `day` chosen in it. */
export const monthAt = (month: Month, day: Day, today: Day): PaneItem => ({
  kind: "month",
  month,
  ...(dayInMonth(month, undefined, today) === day ? {} : { params: { day } }),
});
