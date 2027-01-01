import { panic } from "../../lib/result/index.ts";
import type { TaskStatus } from "./task.ts";

/**
 * A day a task is on: a date as `YYYY-MM-DD`, on the calendar of whoever
 * made the plan, with no time zone. Comparing two as text puts them in order.
 */
export type Day = string;

const MS_A_DAY = 86_400_000;

/** The day as a moment to count with; undefined when `text` is no date in the calendar. */
const momentOf = (text: string): Date | undefined => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return undefined;
  const moment = new Date(`${text}T00:00:00.000Z`);
  // 02-30 may be read as 03-02 rather than refused.
  return Number.isNaN(moment.getTime()) || moment.toISOString().slice(0, 10) !== text
    ? undefined
    : moment;
};

export const isDay = (text: string): text is Day => momentOf(text) !== undefined;

const twoDigits = (value: number): string => String(value).padStart(2, "0");

/** The day it is at `moment` where this device is. */
export const localDay = (moment: Date): Day =>
  [
    String(moment.getFullYear()).padStart(4, "0"),
    twoDigits(moment.getMonth() + 1),
    twoDigits(moment.getDate()),
  ].join("-");

/** When the day after that of `moment` begins where this device is: days are not all 24 hours. */
export const nextMidnight = (moment: Date): Date =>
  new Date(moment.getFullYear(), moment.getMonth(), moment.getDate() + 1);

/** The day `count` days after `day` on the calendar, or before it when negative; undefined past the years 0000 to 9999. */
export const dayAway = (day: Day, count: number): Day | undefined => {
  const moment = momentOfDay(day);
  moment.setUTCDate(moment.getUTCDate() + count);
  const year = moment.getUTCFullYear();
  return year < 0 || year > 9999 ? undefined : moment.toISOString().slice(0, 10);
};

/** The day `count` days after `day`, one the clock of a device can come to. */
const daysAfter = (day: Day, count: number): Day =>
  dayAway(day, count) ?? panic(`no day ${count} days after ${day}`);

/** The days a week can start on (一週從哪天開始), as the settings file names them. */
export const WEEK_STARTS = ["sunday", "monday"] as const;

export type WeekStartsOn = (typeof WEEK_STARTS)[number];

/** What weeks start on until another is chosen. */
export const DEFAULT_WEEK_START: WeekStartsOn = "sunday";

/** How many days after the Sunday of its week, from Sunday to Saturday, `day` is. */
const sinceSunday = (day: Day): number => momentOfDay(day).getUTCDay();

/** How many days after the first of its week `day` is, in weeks that start on `startsOn`. */
export const sinceWeekStart = (day: Day, startsOn: WeekStartsOn): number =>
  (sinceSunday(day) + (startsOn === "monday" ? 6 : 0)) % 7;

/** The day the week of `day` begins on, or the first day there is a way to write. */
export const weekStart = (day: Day, startsOn: WeekStartsOn): Day =>
  dayAway(day, -sinceWeekStart(day, startsOn)) ?? "0000-01-01";

/**
 * The same day of the week after that of `day`, or before it: the nearest
 * there is a way to write, and undefined when no day of that week has one.
 */
export const weekAway = (day: Day, count: 1 | -1, startsOn: WeekStartsOn): Day | undefined => {
  const first = weekStart(day, startsOn);
  const inWeek =
    count === 1 ? dayAway(first, 7 - sinceWeekStart(first, startsOn)) : dayAway(first, -1);
  return inWeek === undefined
    ? undefined
    : (dayAway(day, 7 * count) ?? (count === 1 ? "9999-12-31" : "0000-01-01"));
};

/** The seven days from `first` on, but those past the last there is a way to write. */
export const daysOfWeek = (first: Day): readonly Day[] =>
  Array.from({ length: 7 }, (_, count) => dayAway(first, count) ?? []).flat();

/** The day as a moment to write it from, with `Intl`: its midnight in UTC, to be read in UTC. */
export const momentOfDay = (day: Day): Date => momentOf(day) ?? panic(`not a day: ${day}`);

/** A day offered by its name, wherever a task's day is chosen. */
export type QuickDay = { readonly name: "today" | "tomorrow" | "nextMonday"; readonly day: Day };

/**
 * 今天, 明天 and 下週一, the first Monday after today: on a Monday, the one a
 * week away; on a Sunday it is 明天, and not offered again. Whatever day
 * weeks start on, it is the same.
 */
export const quickDays = (today: Day): readonly QuickDay[] => {
  const tomorrow = daysAfter(today, 1);
  const nextMonday = daysAfter(today, (8 - sinceSunday(today)) % 7 || 7);
  return [
    { name: "today", day: today },
    { name: "tomorrow", day: tomorrow },
    ...(nextMonday === tomorrow ? [] : [{ name: "nextMonday" as const, day: nextMonday }]),
  ];
};

/** A day offered by its name, wherever the day a task was finished on (完成日期) is chosen. */
export type FinishDay = { readonly name: "today" | "yesterday" | "planned"; readonly day: Day };

/** 今天, 昨天 and 排定那天, `planned`, the day the task is on, when that is before both. */
export const finishDays = (today: Day, planned: Day | null): readonly FinishDay[] => {
  const yesterday = daysAfter(today, -1);
  return [
    { name: "today", day: today },
    { name: "yesterday", day: yesterday },
    ...(planned !== null && planned < yesterday
      ? [{ name: "planned" as const, day: planned }]
      : []),
  ];
};

/** How many days after `from` the day `to` is; negative when it is before it. */
const daysBetween = (from: Day, to: Day): number =>
  Math.round((momentOfDay(to).getTime() - momentOfDay(from).getTime()) / MS_A_DAY);

/** Whether `day` is a year or more from `today`: without its year it would be taken for the nearer one. */
export const isYearAway = (day: Day, today: Day): boolean =>
  Math.abs(daysBetween(today, day)) >= 365;

/** What the row of a task says of its day: a word for a near one, or its date and what goes with it. */
export type DayToSay =
  | "today"
  | "tomorrow"
  | {
      /** For an open task's day to come. */
      readonly withWeekday: boolean;
      /** An open task's day has gone by. */
      readonly overdue: boolean;
    };

export const dayToSay = (day: Day, today: Day, status: TaskStatus): DayToSay => {
  const away = daysBetween(today, day);
  if (away === 0) return "today";
  if (away === 1) return "tomorrow";
  const isOpen = status === "open";
  return {
    withWeekday: isOpen && away > 0,
    overdue: isOpen && away < 0,
  };
};
