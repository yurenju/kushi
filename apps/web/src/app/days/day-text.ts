/** How the interface writes a day, as each language does: a task's in its row, one in full, a month's name. */
import {
  type Day,
  daysOfWeek,
  dayToSay,
  isYearAway,
  momentOfDay,
  type QuickDay,
  type TaskStatus,
  weekStart,
  type WeekStartsOn,
} from "@kushi/core/core/tasks/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { daysMessages } from "./days.messages.ts";

const written = (day: Day, options: Intl.DateTimeFormatOptions): string =>
  t.date(momentOfDay(day), { timeZone: "UTC", ...options });

/**
 * Chinese writes a short date in digits alone, a space around the digits of a
 * long one, and 「週三」 for a day of the week even in full, which is not how
 * `Intl` has it. Every other language is written as `Intl` does.
 */
const isChinese = (): boolean => t.language() === "zh-Hant";
const spaced = (date: string): string =>
  isChinese() ? date.replaceAll(/(?<=\d)(?=[年月日])|(?<=[年月])(?=\d)/gu, " ") : date;

/** The day of the week, as it is beside a date: 「週三」. */
export const weekdayName = (day: Day): string =>
  written(day, { weekday: isChinese() ? "short" : "long" });

/** The day of the week over the days on it, side by side: 「週三」. */
export const weekdayShort = (day: Day): string => written(day, { weekday: "short" });

/** The day of the week as the head of a calendar's column: 「三」. */
export const weekdayInitial = (day: Day): string => written(day, { weekday: "narrow" });

/** The days of any week that starts on `startsOn`: the heads of a calendar's columns are written from them. */
export const anyWeek = (startsOn: WeekStartsOn): readonly Day[] =>
  daysOfWeek(weekStart("2026-12-23", startsOn));

const shortDate = (day: Day, more: Intl.DateTimeFormatOptions): string =>
  written(day, { month: isChinese() ? "numeric" : "short", day: "numeric", ...more });

/** The year, for a date a year or more from `today`, which would be taken for the nearer one. */
const yearOf = (day: Day, today: Day): Intl.DateTimeFormatOptions =>
  isYearAway(day, today) ? { year: "numeric" } : {};

/** A day as 「12/28」, for beside a name that says the rest. */
export const monthAndDay = (day: Day): string => shortDate(day, {});

/** A day of a week that is shown, as the heading of what is on it: 「週日 12/27」. */
export const weekdayAndDate = (day: Day, today: Day): string =>
  isChinese()
    ? `${weekdayName(day)} ${dateLabel(day, today)}`
    : shortDate(day, { ...yearOf(day, today), weekday: "short" });

/** A day in full, as it is read out: 「2026 年 12 月 23 日 週三」. */
export const dateInFull = (day: Day): string =>
  isChinese()
    ? `${spaced(written(day, { dateStyle: "long" }))} ${weekdayName(day)}`
    : written(day, { dateStyle: "full" });

/** A date alone, as a heading has it, the year only when it is another than that of `today`: 「12 月 2 日」. */
export const longDate = (day: Day, today: Day): string =>
  spaced(
    written(day, {
      month: "long",
      day: "numeric",
      ...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: "numeric" }),
    }),
  );

/** The time of day in this device's time zone; Chinese has it by 24 hours, as it does everywhere in Kushi: 「15:04」. */
export const timeOfDay = (at: Date): string =>
  isChinese()
    ? t.date(at, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    : t.date(at, { timeStyle: "short" });

/** The month `month` (`YYYY-MM`), as a calendar is headed: 「2026 年 12 月」. */
export const monthName = (month: string): string =>
  spaced(written(`${month}-01`, { year: "numeric", month: "long" }));

/** The date of a day alone, the year only when it is a year or more from `today`: 「12/28」. */
export const dateLabel = (day: Day, today: Day): string => shortDate(day, yearOf(day, today));

/** A day offered by its name: 今天, 明天, 下週一. */
export const quickDayName = (name: QuickDay["name"]): string => t(daysMessages[name]);

/**
 * How a task's day reads in its row: 今天, 明天, 「12/21 過期」 for an open
 * task's day gone by, 「12/28 週一」 for a later one, and the date alone for
 * a finished task.
 */
export const dayLabel = (day: Day, today: Day, status: TaskStatus): string => {
  const said = dayToSay(day, today, status);
  if (typeof said === "string") return t(daysMessages[said]);
  const date = dateLabel(day, today);
  if (said.overdue) return t(daysMessages.overdue, { date });
  if (!said.withWeekday) return date;
  return isChinese()
    ? `${date} ${weekdayName(day)}`
    : shortDate(day, { ...yearOf(day, today), weekday: "short" });
};
