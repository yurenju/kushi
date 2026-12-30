import type { CSSProperties } from "react";
import type { CalendarEvent } from "@kushi/core/core/events/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { timeOfDay } from "../days/day-text.ts";
import { eventsMessages } from "./events.messages.ts";
import type { DayEvent } from "./use-events.ts";
import "../styles/events.css";

/** What an event is called: its title, or what is known of it in place of one. */
export const eventTitle = ({ title, busy }: CalendarEvent): string =>
  title ?? t(busy === true ? eventsMessages.busy : eventsMessages.untitled);

/** The colour of a calendar, for what is drawn in it (events.css). */
export const inColor = (color: string): CSSProperties & { readonly "--event-color": string } => ({
  "--event-color": color,
});

/** An event (EventRow in docs/design-system.md) on one of its days: when it starts there, and its title. Only read: not checked, not dragged. */
export const EventRow = (props: { readonly shown: DayEvent }) => {
  const { event, calendar, start } = props.shown;
  return (
    <li className="event-row" style={inColor(calendar.color)}>
      {event.when._tag === "Days" ? (
        <span className="event-time event-all-day">{t(eventsMessages.allDay)}</span>
      ) : (
        <span className="event-time">{start !== undefined && timeOfDay(start)}</span>
      )}{" "}
      <span className="event-title">{eventTitle(event)}</span>
    </li>
  );
};

/** The events of a day, one under the other; nothing where there are none. */
export const EventList = (props: { readonly events: readonly DayEvent[] }) =>
  props.events.length > 0 && (
    <ul className="event-list">
      {props.events.map((shown) => (
        <EventRow key={`${shown.calendar.id} ${shown.event.id}`} shown={shown} />
      ))}
    </ul>
  );
