import { type Day, localDay } from "../tasks/index.ts";
import type { CalendarEvent, EventWhen } from "./event.ts";

/** The first and the last day an event is on, on this device's calendar. */
export const daysOfEvent = (when: EventWhen): { readonly first: Day; readonly last: Day } =>
  when._tag === "Days"
    ? when
    : {
        first: localDay(new Date(when.start)),
        // One that ends at midnight is not on the day that begins then.
        last: localDay(new Date(Math.max(when.start, when.end - 1))),
      };

const startOf = ({ when }: CalendarEvent): number =>
  when._tag === "Days" ? -Infinity : when.start;

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The events on `day`, on this device's calendar: those of whole days first, the others by when they start. */
export const eventsOn = (events: readonly CalendarEvent[], day: Day): readonly CalendarEvent[] =>
  events
    .filter(({ when }) => {
      const { first, last } = daysOfEvent(when);
      return first <= day && day <= last;
    })
    .toSorted(
      (a, b) =>
        Number(startOf(a) > startOf(b)) - Number(startOf(a) < startOf(b)) ||
        compare(a.title ?? "", b.title ?? "") ||
        compare(a.calendar, b.calendar) ||
        compare(a.id, b.id),
    );

/** When `event` starts, to be written beside it on `day`; undefined for whole days, and after its first day. */
export const startOnDay = (event: CalendarEvent, day: Day): Date | undefined =>
  event.when._tag === "Times" && daysOfEvent(event.when).first === day
    ? new Date(event.when.start)
    : undefined;
