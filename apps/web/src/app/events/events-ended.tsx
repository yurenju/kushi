import { type Day, dayAway, localDay } from "@kushi/core/core/tasks/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { dateLabel, timeOfDay } from "../days/day-text.ts";
import { accountPageAddress, useRemoteStatus } from "../vault/remote-status.ts";
import { useVault } from "../vault/vault-context.ts";
import { eventsMessages } from "./events.messages.ts";
import { useKeptEvents } from "./use-events.ts";
import "../styles/events.css";

/** What the strip says, over events read at `readAt`, or none ever read. */
const saidOf = (readAt: Date | undefined, today: Day): string => {
  if (readAt === undefined) return t(eventsMessages.ended);
  const day = localDay(readAt);
  const time = timeOfDay(readAt);
  if (day === today) return t(eventsMessages.endedToday, { time });
  if (day === dayAway(today, -1)) return t(eventsMessages.endedYesterday, { time });
  return t(eventsMessages.endedOn, { date: dateLabel(day, today), time });
};

/**
 * Under the title of a day, a week or a month (EventsEnded in
 * docs/design-system.md) while Google no longer accepts what was linked:
 * when the events on the days from `first` to `last` were read, the oldest
 * of them, and the way to link it again. Nothing otherwise, also offline.
 */
export const EventsEnded = (props: {
  readonly first: Day;
  readonly last: Day;
  readonly today: Day;
}) => {
  const { first, last, today } = props;
  const { ended, readAt } = useKeptEvents();
  const server = useRemoteStatus(useVault())?.server;
  if (!ended || server === undefined) return null;
  const read = [...readAt].flatMap(([day, at]) => (first <= day && day <= last ? at : []));
  return (
    <div className="events-ended" role="status">
      <span>{saidOf(read.length === 0 ? undefined : new Date(Math.min(...read)), today)}</span>
      <a
        href={`${accountPageAddress(server)}#google-calendar`}
        target="_blank"
        rel="noopener noreferrer"
      >
        {t(eventsMessages.reconnect)}
      </a>
    </div>
  );
};
