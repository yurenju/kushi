import { type Day, dayAway, isDay, sinceWeekStart, type WeekStartsOn } from "../tasks/index.ts";

/** A month of the calendar, as `YYYY-MM`. */
export type Month = string;

/** Whether `text` is a month there is, as `YYYY-MM`. */
export const isMonth = (text: string): text is Month => text.length === 7 && isDay(`${text}-01`);

export const monthOf = (day: Day): Month => day.slice(0, 7);

/** The last day of `month`. */
const lastOf = (month: Month): Day =>
  ["31", "30", "29"].map((date) => `${month}-${date}`).find(isDay) ?? `${month}-28`;

/**
 * The weeks `month` has days in, each seven days from `startsOn`, with the
 * days of the months around it that fill the first and the last. Undefined
 * where the calendar has no day there is a way to write (`dayAway`).
 */
export const monthWeeks = (
  month: Month,
  startsOn: WeekStartsOn,
): readonly (readonly (Day | undefined)[])[] => {
  const first = `${month}-01`;
  const last = lastOf(month);
  const lead = sinceWeekStart(first, startsOn);
  const count = Math.ceil((lead + Number(last.slice(8))) / 7);
  return Array.from({ length: count }, (_, week) =>
    Array.from({ length: 7 }, (_day, weekday) => dayAway(first, week * 7 + weekday - lead)),
  );
};

/** The day looked at in `month` while none is chosen: `today` in its own month, and the first in any other. */
export const firstLookedAt = (month: Month, today: Day): Day =>
  monthOf(today) === month ? today : `${month}-01`;

/**
 * The day looked at in `month` as it is shown (`monthWeeks`): the one
 * `chosen`, while it is one of those; or else `firstLookedAt`.
 */
export const dayInMonth = (
  month: Month,
  chosen: string | undefined,
  today: Day,
  startsOn: WeekStartsOn,
): Day =>
  monthWeeks(month, startsOn)
    .flat()
    .find((day) => day !== undefined && day === chosen) ?? firstLookedAt(month, today);

/** The same date `count` months after that of `day`, or the last of a month too short; undefined past the years there are. */
export const monthAway = (day: Day, count: number): Day | undefined => {
  const months = Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1 + count;
  if (months < 0 || months >= 10_000 * 12) return undefined;
  const year = String(Math.floor(months / 12)).padStart(4, "0");
  const month = `${year}-${String((months % 12) + 1).padStart(2, "0")}`;
  const same = `${month}-${day.slice(8)}`;
  return isDay(same) ? same : lastOf(month);
};
