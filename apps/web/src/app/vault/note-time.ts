import { type ModifiedTime, modifiedTime } from "@kushi/core/core/note-list/index.ts";
import { match } from "@kushi/core/lib/result/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { noteListMessages } from "./note-list.messages.ts";

/** How the row of a note says when it was last modified; as short as can be. */
export const modifiedLabel = (time: ModifiedTime): string =>
  match(time, {
    JustNow: () => t(noteListMessages.modifiedNow),
    MinutesAgo: ({ count }) => t(noteListMessages.modifiedMinutes, { count }),
    HoursAgo: ({ count }) => t(noteListMessages.modifiedHours, { count }),
    Yesterday: () => t(noteListMessages.modifiedYesterday),
    Day: ({ date }) => t.date(date, { month: "numeric", day: "numeric" }),
    Month: ({ date }) => t.date(date, { year: "numeric", month: "numeric" }),
  });

/** How the row of any file says when it was last modified; undefined when not known. */
export const timeText = (modifiedAt: number | undefined, now: Date): string | undefined => {
  const time = modifiedTime(modifiedAt, now);
  return time && modifiedLabel(time);
};
