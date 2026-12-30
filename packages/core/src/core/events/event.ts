// An event (行程) of Google Calendar, as Kushi shows it: read only, and never
// written into the vault (ADR 0026).
import type { Day } from "../tasks/index.ts";

/** One of the calendars (日曆) of the linked Google account chosen to be shown. */
export type EventCalendar = {
  readonly id: string;
  readonly name: string;
  /** Its colour in Google Calendar, as `#rrggbb`. */
  readonly color: string;
};

/** When an event is: whole days, whatever the time zone, or from one moment to another. */
export type EventWhen =
  | { readonly _tag: "Days"; readonly first: Day; readonly last: Day }
  /** Milliseconds since the epoch. */
  | { readonly _tag: "Times"; readonly start: number; readonly end: number };

export type CalendarEvent = {
  /** Unique within its calendar; each time of a repeating event has its own. */
  readonly id: string;
  /** The ID of its calendar. */
  readonly calendar: string;
  readonly title?: string;
  /** Only that the time is taken may be seen, not what for. */
  readonly busy?: true;
  readonly when: EventWhen;
  readonly location?: string;
  /** Plain text, whatever Google had. */
  readonly description?: string;
  /** Its page in Google Calendar. */
  readonly link?: string;
};
