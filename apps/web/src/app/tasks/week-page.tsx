import { useRouteContext } from "@tanstack/react-router";
import {
  type Day,
  daysOfWeek,
  isDay,
  tasksInWeek,
  weekAway,
  weekStart,
} from "@kushi/core/core/tasks/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { dateLabel } from "../days/day-text.ts";
import { EventsEnded } from "../events/events-ended.tsx";
import { useEvents } from "../events/use-events.ts";
import { useOpening, usePaneItem } from "../panes/panes.tsx";
import { pageMessages } from "../routes/routes.messages.ts";
import { useSettingsShown } from "../settings/vault-settings.ts";
import { NoNote } from "../vault/no-note.tsx";
import { DayTasks } from "./day-tasks.tsx";
import { tasksMessages } from "./tasks.messages.ts";
import { TurnHead } from "./turn-head.tsx";
import { useDayLists } from "./use-day-lists.tsx";
import "../styles/task-week.css";

/**
 * 一週 (Week View, docs/design-system.md): the seven days of the
 * week the day the pane is at is in, each with its events and the tasks planned
 * for it (`tasksInWeek`), and a row that adds one to it. Beside one another in a wide
 * pane, under one another in any other: the same elements, laid out by
 * task-week.css alone, so what is half typed stays.
 */
export const WeekPage = () => {
  const item = usePaneItem();
  const day = item.kind === "week" ? item.day : undefined;
  if (day === undefined) return null;
  return isDay(day) ? (
    <Week day={day} />
  ) : (
    <NoNote key={day}>{t(pageMessages.noteNotFound)}</NoNote>
  );
};

const Week = (props: {
  /** Any day of it: the one the day's own page is of. */
  readonly day: Day;
}) => {
  const { clock } = useRouteContext({ from: "__root__" });
  const opening = useOpening();
  const { today, file, list, adds, offNotice, over } = useDayLists(clock);
  const { weekStartsOn } = useSettingsShown();
  const days = daysOfWeek(weekStart(props.day, weekStartsOn));
  const [first, last] = [days[0] ?? props.day, days.at(-1) ?? props.day];
  const eventsOn = useEvents(first, last);
  return (
    <div className="task-page week-page">
      <WeekHead
        day={props.day}
        first={first}
        last={last}
        today={today}
        // The weeks gone over are not pages to go back to.
        onTurn={(day) => opening.turnInto({ kind: "week", day })}
      />
      <EventsEnded first={first} last={last} today={today} />
      {offNotice}
      <div className="week-days">
        {days.map((day) => (
          <DayTasks
            key={day}
            day={day}
            events={eventsOn(day)}
            list={list}
            tasks={tasksInWeek(file, day)}
            adds={adds}
          />
        ))}
      </div>
      {over}
    </div>
  );
};

/** Which week it is, and the ways to others: to the same day of the week there. */
const WeekHead = (props: {
  readonly day: Day;
  readonly first: Day;
  readonly last: Day;
  readonly today: Day;
  readonly onTurn: (day: Day) => void;
}) => {
  const { day, first, last, today, onTurn } = props;
  const { weekStartsOn } = useSettingsShown();
  return (
    <TurnHead
      title={t(tasksMessages.weekRange, {
        from: dateLabel(first, today),
        to: dateLabel(last, today),
      })}
      previous={{ label: t(tasksMessages.previousWeek), to: weekAway(day, -1, weekStartsOn) }}
      now={{ label: t(tasksMessages.thisWeek), to: today }}
      next={{ label: t(tasksMessages.nextWeek), to: weekAway(day, 1, weekStartsOn) }}
      onTurn={onTurn}
    />
  );
};
