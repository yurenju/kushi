import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** How the interface writes days, for tasks, daily notes and the activity log. */
export const daysMessages = defineMessages("days", {
  today: {
    about:
      "The day it is now: a task's day in its row, a choice of day on a button or in a menu, the link to today's daily note, and the heading of today's entries in the activity log",
    en: "Today",
  },
  tomorrow: {
    about:
      "The day after today: a task's day in its row, and a choice of day on a button or in a menu",
    en: "Tomorrow",
  },
  nextMonday: {
    about: "A choice of day for a task, on a button or in a menu: the first Monday after today",
    en: "Next Monday",
  },
  overdue: {
    about:
      "A task's day in its row, gone by with the task still to do. {date}: that day, short, as “Dec 21”",
    en: "{date}, overdue",
  },
  overdueThere: {
    about:
      "In the row of a task still to do, in the list of a day gone by, whose date is over the list: that it is overdue",
    en: "Overdue",
  },
  views: {
    about:
      "aria-label of the buttons at the top of a daily note, a week or a month that go from one of these to another",
    en: "Show as",
  },
  dayView: { about: "One of those buttons: the daily note of the day", en: "Day" },
  weekView: { about: "One of those buttons: the days of a week, each with its tasks", en: "Week" },
  monthView: {
    about: "One of those buttons: the days of a month, each with its tasks",
    en: "Month",
  },
});
