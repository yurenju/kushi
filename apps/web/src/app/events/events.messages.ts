import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** The texts of the events (行程) of Google Calendar in a day, a week and a month. */
export const eventsMessages = defineMessages("events", {
  title: { about: "Heading over the events of a day, above its tasks", en: "Events" },
  allDay: {
    about: "Before the title of an event that takes the whole day, where others have a time",
    en: "All day",
  },
  untitled: { about: "In place of the title of an event that has none", en: "(No title)" },
  busy: {
    about: "In place of the title of an event of which only that the time is taken may be seen",
    en: "Busy",
  },
  onDay: {
    about:
      "In the card of an event: one that takes a whole day. {date}: that day, as “Wed, Dec 23”",
    en: "{date}, all day",
  },
  atTimes: {
    about:
      "In the card of an event: when it is. {date}: its day, as “Wed, Dec 23”; {start}, {end}: the times of day",
    en: "{date}, {start} – {end}",
  },
  atTime: {
    about:
      "In the card of an event that takes no time. {date}: its day, as “Wed, Dec 23”; {time}: the time of day",
    en: "{date}, {time}",
  },
  dateAndTime: {
    about:
      "When an event over several days starts, or ends, in the text below. {date}: the day, as “Wed, Dec 23”; {time}: the time of day",
    en: "{date}, {time}",
  },
  fromTo: {
    about:
      "In the card of an event over several days. {from}, {to}: its first and last day, as “Wed, Dec 23”, or with the time, as the text above has them",
    en: "{from} – {to}",
  },
  location: { about: "Name of a field in the card of an event: where it is", en: "Location" },
  description: {
    about: "Name of a field in the card of an event: what was written about it",
    en: "Description",
  },
  calendar: {
    about: "Name of a field in the card of an event: the calendar it is in",
    en: "Calendar",
  },
  openInGoogle: {
    about: "Link in the card of an event: its page in Google Calendar, in a new tab",
    en: "Open in Google Calendar",
  },
  dayWithEvents: {
    about:
      "First part of the aria-label of a day of the month shown, or all of it when it has no task. {date}: the day in full, with its day of the week; count: how many events are on it",
    en: { one: "{date}, {count} event", other: "{date}, {count} events" },
  },
  ended: {
    about:
      "Under the title of a day, a week or a month, beside a link to the account page: Google no longer accepts what the person linked",
    en: "Google Calendar needs to be reconnected.",
  },
  endedToday: {
    about: "The same, over events read earlier today. {time}: the time of day",
    en: "Google Calendar needs to be reconnected. These events were read today at {time}.",
  },
  endedYesterday: {
    about: "The same, over events read the day before. {time}: the time of day",
    en: "Google Calendar needs to be reconnected. These events were read yesterday at {time}.",
  },
  endedOn: {
    about:
      "The same, over events read before that. {date}: that day, short, as “Dec 21”; {time}: the time of day",
    en: "Google Calendar needs to be reconnected. These events were read on {date} at {time}.",
  },
  reconnect: {
    about: "The link beside that: opens the account page on the server, where it is linked again",
    en: "Reconnect",
  },
});
