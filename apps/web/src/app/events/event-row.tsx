import type { CSSProperties } from "react";
import type { Day } from "@kushi/core/core/tasks/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { timeOfDay } from "../days/day-text.ts";
import { useEventCard } from "./event-card.tsx";
import { eventTitle } from "./event-text.ts";
import { eventsMessages } from "./events.messages.ts";
import type { DayEvent } from "./use-events.ts";
import "../styles/events.css";

/** The colour of a calendar, for what is drawn in it (events.css). */
export const inColor = (color: string): CSSProperties & { readonly "--event-color": string } => ({
  "--event-color": color,
});

/**
 * An event (EventRow in docs/design-system.md) on one of its days: when it
 * starts there, and its title. Pressed, it opens its card. Only read: not
 * checked, not dragged.
 */
export const EventRow = (props: { readonly shown: DayEvent; readonly today: Day }) => {
  const { event, calendar, start } = props.shown;
  const { button, buttonProps, card } = useEventCard(props.shown, props.today);
  return (
    <li className="event-item" style={inColor(calendar.color)}>
      <button ref={button} type="button" className="event-row" {...buttonProps}>
        {event.when._tag === "Days" ? (
          <span className="event-time event-all-day">{t(eventsMessages.allDay)}</span>
        ) : (
          <span className="event-time">{start !== undefined && timeOfDay(start)}</span>
        )}{" "}
        <span className="event-title">{eventTitle(event)}</span>
      </button>
      {card}
    </li>
  );
};

/** The events of a day, one under the other; nothing where there are none. */
export const EventList = (props: { readonly events: readonly DayEvent[]; readonly today: Day }) =>
  props.events.length > 0 && (
    <ul className="event-list">
      {props.events.map((shown) => (
        <EventRow
          key={`${shown.calendar.id} ${shown.event.id}`}
          shown={shown}
          today={props.today}
        />
      ))}
    </ul>
  );
