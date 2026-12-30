import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import {
  type CalendarEvent,
  daysOfEvent,
  type EventCalendar,
  eventsOn,
  startOnDay,
} from "@kushi/core/core/events/index.ts";
import type { Day } from "@kushi/core/core/tasks/index.ts";
import { type KeptEvents, NO_EVENTS } from "@kushi/core/sync/kept-events.ts";
import type { EventsSource } from "../../adapters/events-source.ts";
import { remoteOf } from "../../adapters/remote-vault.ts";
import { useVault } from "../vault/vault-context.ts";

/** An event as one day has it. */
export type DayEvent = {
  readonly event: CalendarEvent;
  readonly calendar: EventCalendar;
  /** When it starts; undefined for whole days, and after its first day. */
  readonly start: Date | undefined;
};

const nothingToHear = () => () => undefined;

/** The events of the open vault's account; undefined without a server (本機模式). */
const useEventsSource = (): EventsSource | undefined => remoteOf(useVault())?.calendarEvents;

/** The events this device keeps, kept current; none without a server, or with nothing linked. */
export const useKeptEvents = (): KeptEvents => {
  const source = useEventsSource();
  return useSyncExternalStore(source?.subscribe ?? nothingToHear, () =>
    source === undefined ? NO_EVENTS : source.getSnapshot(),
  );
};

/**
 * The events (行程) on each of the days from `first` to `last`, in the order
 * they are listed in: as last read, and read again as these days come to be
 * shown and whenever the person comes back to Kushi or to the network. Not
 * a check of `ComingBack`, which waits for each: Google may be slow, and
 * nothing else is to wait for it.
 */
export const useEvents = (first: Day, last: Day): ((day: Day) => readonly DayEvent[]) => {
  const source = useEventsSource();
  const { events, calendars } = useKeptEvents();
  useEffect(() => {
    if (source === undefined) return undefined;
    const read = () => {
      if (document.visibilityState === "visible") void source.read({ first, last });
    };
    void source.read({ first, last });
    window.addEventListener("focus", read);
    window.addEventListener("online", read);
    document.addEventListener("visibilitychange", read);
    return () => {
      window.removeEventListener("focus", read);
      window.removeEventListener("online", read);
      document.removeEventListener("visibilitychange", read);
    };
  }, [source, first, last]);
  const near = useMemo(() => {
    const byId = new Map(calendars.map((calendar) => [calendar.id, calendar]));
    return {
      byId,
      events: events.filter(({ when }) => {
        const days = daysOfEvent(when);
        return days.first <= last && first <= days.last;
      }),
    };
  }, [events, calendars, first, last]);
  return useCallback(
    (day) =>
      eventsOn(near.events, day).flatMap((event) => {
        const calendar = near.byId.get(event.calendar);
        return calendar === undefined ? [] : { event, calendar, start: startOnDay(event, day) };
      }),
    [near],
  );
};
