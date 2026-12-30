import { useRouteContext } from "@tanstack/react-router";
import { type CSSProperties, useRef, useState } from "react";
import {
  dayInMonth,
  isMonth,
  type Month,
  monthAway,
  monthOf,
  monthWeeks,
} from "@kushi/core/core/daily-notes/index.ts";
import {
  type Day,
  daysOfWeek,
  type Task,
  tasksInWeek,
  weekStart,
} from "@kushi/core/core/tasks/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { dateInFull, monthName, weekdayInitial } from "../days/day-text.ts";
import { EventRow, inColor } from "../events/event-row.tsx";
import { eventsMessages } from "../events/events.messages.ts";
import { EventsEnded } from "../events/events-ended.tsx";
import { type DayEvent, useEvents } from "../events/use-events.ts";
import { monthAt } from "../panes/month-item.ts";
import { useOpening, usePaneItem } from "../panes/panes.tsx";
import { pageMessages } from "../routes/routes.messages.ts";
import { DayLink } from "../vault/day-link.tsx";
import { NoNote } from "../vault/no-note.tsx";
import { DayTasks } from "./day-tasks.tsx";
import { takesTasks } from "./task-drag.tsx";
import { type TaskListProps, TaskRow } from "./task-row.tsx";
import { tasksMessages } from "./tasks.messages.ts";
import { TurnHead } from "./turn-head.tsx";
import { useMonthRoom } from "./use-month-room.ts";
import { useDayLists } from "./use-day-lists.tsx";
import "../styles/task-month.css";

/**
 * 一個月 (Month View, docs/design-system.md): the weeks a month has days in,
 * from Sunday, each day with its events and the tasks a week has on it
 * (`tasksInWeek`), as many as there is room for. In a narrow pane and on a
 * phone, a day only has dots, and the one chosen has both under the month.
 */
export const MonthPage = () => {
  const item = usePaneItem();
  if (item.kind !== "month") return null;
  return isMonth(item.month) ? (
    <MonthShown month={item.month} chosen={item.params?.["day"]} />
  ) : (
    <NoNote key={item.month}>{t(pageMessages.noteNotFound)}</NoNote>
  );
};

/** Any week, from its Sunday: the heads of the columns are written from it. */
const A_WEEK = daysOfWeek(weekStart("2026-12-23"));

const rowsOf = (weeks: number): CSSProperties & { readonly "--weeks": number } => ({
  "--weeks": weeks,
});

const MonthShown = (props: {
  readonly month: Month;
  /** The day chosen in it, if any; whatever the address has. */
  readonly chosen: string | undefined;
}) => {
  const { month } = props;
  const { clock } = useRouteContext({ from: "__root__" });
  const opening = useOpening();
  const { today, file, list, adds, offNotice, over } = useDayLists(clock);
  // The day it was as the month came to be shown: past midnight another is not
  // chosen by itself, with a task half typed on this one.
  const [came, setCame] = useState({ month, today });
  if (came.month !== month) setCame({ month, today });
  const grid = useRef<HTMLOListElement>(null);
  const { narrow, lines } = useMonthRoom(grid);
  const weeks = monthWeeks(month);
  const chosen = dayInMonth(month, props.chosen, came.today);
  const days = weeks.flat().filter((day) => day !== undefined);
  const [first, last] = [days[0] ?? chosen, days.at(-1) ?? chosen];
  const eventsOn = useEvents(first, last);
  return (
    <div className="task-page month-page">
      <TurnHead
        title={monthName(month)}
        previous={{
          label: t(tasksMessages.previousMonth),
          to: monthAway(`${month}-01`, -1),
        }}
        now={{ label: t(tasksMessages.thisMonth), to: today }}
        next={{ label: t(tasksMessages.nextMonth), to: monthAway(`${month}-01`, 1) }}
        // The months gone over are not pages to go back to, nor is a day chosen in one.
        onTurn={(day) => {
          setCame({ month, today });
          opening.turnInto({ kind: "month", month: monthOf(day) });
        }}
      />
      <EventsEnded first={first} last={last} today={today} />
      {offNotice}
      <div className="month-weekdays" aria-hidden="true">
        {A_WEEK.map((day) => (
          <span key={day}>{weekdayInitial(day)}</span>
        ))}
      </div>
      <ol
        ref={grid}
        className="month-days"
        style={rowsOf(weeks.length)}
        data-narrow={narrow ? "" : undefined}
      >
        {weeks.flat().map((day, index) =>
          day === undefined ? (
            <li key={index} className="month-day" />
          ) : (
            <MonthDay
              key={day}
              day={day}
              isOutside={monthOf(day) !== month}
              events={eventsOn(day)}
              tasks={tasksInWeek(file, day)}
              list={list}
              lines={lines}
              choosing={
                narrow
                  ? {
                      isChosen: day === chosen,
                      onChoose: () => opening.turnInto(monthAt(month, day, came.today)),
                    }
                  : undefined
              }
            />
          ),
        )}
      </ol>
      {narrow && (
        <DayTasks
          day={chosen}
          events={eventsOn(chosen)}
          tasks={tasksInWeek(file, chosen)}
          list={list}
          adds={adds}
          opener={
            <DayLink day={chosen} className="month-open-day">
              {t(tasksMessages.openThisDay)}
            </DayLink>
          }
        />
      )}
      {over}
    </div>
  );
};

/** The most dots for the calendars with events on a day, a colour each; its tasks have one more. */
const MOST_DOTS = 3;

/** A day as it is read out: its date in full, and how many events and tasks it has. */
const dayName = (day: Day, events: number, tasks: number): string => {
  const inFull = dateInFull(day);
  const date =
    events === 0 ? inFull : t(eventsMessages.dayWithEvents, { date: inFull, count: events });
  if (tasks > 0) return t(tasksMessages.dayWithTasks, { date, count: tasks });
  return events > 0 ? date : t(tasksMessages.dayWithoutTasks, { date });
};

/** A day of the month: its date, which opens it, its events and its tasks; or, where days are chosen, its date and dots. */
const MonthDay = (props: {
  readonly day: Day;
  /** Whether it is of the month before or after. */
  readonly isOutside: boolean;
  readonly events: readonly DayEvent[];
  readonly tasks: readonly Task[];
  readonly list: TaskListProps;
  /** How many events and tasks there is room for, a line each. */
  readonly lines: number;
  readonly choosing: { readonly isChosen: boolean; readonly onChoose: () => void } | undefined;
}) => {
  const { day, events, tasks, list, lines, choosing } = props;
  const isToday = day === list.today;
  const current = isToday ? ({ "aria-current": "date" } as const) : {};
  const number = <span className="month-day-number">{Number(day.slice(-2))}</span>;
  // The last line says how many more there are.
  const all = events.length + tasks.length;
  const room = all <= lines ? all : Math.max(0, lines - 1);
  const shownTasks = tasks.slice(0, Math.max(0, room - events.length));
  const name = dayName(day, events.length, tasks.length);
  return (
    <li
      className="month-day"
      data-outside={props.isOutside ? "" : undefined}
      data-today={isToday ? "" : undefined}
      {...takesTasks(day)}
    >
      {choosing !== undefined ? (
        <button
          type="button"
          className="month-day-choose"
          aria-label={name}
          aria-pressed={choosing.isChosen}
          {...current}
          onClick={choosing.onChoose}
        >
          {number}
          {all > 0 && (
            <span className="month-day-dots">
              {[...new Set(events.map(({ calendar }) => calendar.color))]
                .slice(0, MOST_DOTS)
                .map((color) => (
                  <span
                    key={color}
                    className="month-day-dot"
                    data-calendar
                    style={inColor(color)}
                  />
                ))}
              {tasks.length > 0 && <span className="month-day-dot" />}
            </span>
          )}
        </button>
      ) : (
        <>
          <DayLink day={day} className="month-day-link" aria-label={name} {...current}>
            {number}
          </DayLink>
          <ul className="month-day-tasks">
            {events.slice(0, room).map((shown) => (
              <EventRow
                key={`${shown.calendar.id} ${shown.event.id}`}
                shown={shown}
                today={list.today}
              />
            ))}
            {shownTasks.map((task) => (
              <TaskRow key={task.id} task={task} {...list} listDay={day} />
            ))}
            {room < all && (
              <li>
                <DayLink day={day} className="month-day-more">
                  {t(tasksMessages.moreOnDay, { count: all - room })}
                </DayLink>
              </li>
            )}
          </ul>
        </>
      )}
    </li>
  );
};
