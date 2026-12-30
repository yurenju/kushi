/** How the interface writes an event (行程): what it is called, and when it is. */
import { type CalendarEvent, daysOfEvent, type EventWhen } from "@kushi/core/core/events/index.ts";
import { type Day, localDay } from "@kushi/core/core/tasks/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { timeOfDay, weekdayAndDate } from "../days/day-text.ts";
import { eventsMessages } from "./events.messages.ts";

/** What an event is called: its title, or what is known of it in place of one. */
export const eventTitle = ({ title, busy }: CalendarEvent): string =>
  title ?? t(busy === true ? eventsMessages.busy : eventsMessages.untitled);

/** All of when it is: 「週三 12/23，19:00 – 20:30」, 「週二 12/22 – 週四 12/24」. */
export const eventWhen = (when: EventWhen, today: Day): string => {
  const { first, last } = daysOfEvent(when);
  const [date, to] = [weekdayAndDate(first, today), weekdayAndDate(last, today)];
  if (when._tag === "Days") {
    return first === last
      ? t(eventsMessages.onDay, { date })
      : t(eventsMessages.fromTo, { from: date, to });
  }
  const [start, end] = [timeOfDay(new Date(when.start)), timeOfDay(new Date(when.end))];
  if (when.end <= when.start) return t(eventsMessages.atTime, { date, time: start });
  if (first === last) return t(eventsMessages.atTimes, { date, start, end });
  return t(eventsMessages.fromTo, {
    from: t(eventsMessages.dateAndTime, { date, time: start }),
    // Its own day: one that ends at midnight does so on the day after the last it is on.
    to: t(eventsMessages.dateAndTime, {
      date: weekdayAndDate(localDay(new Date(when.end)), today),
      time: end,
    }),
  });
};
