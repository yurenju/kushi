import { useRouteContext } from "@tanstack/react-router";
import { type CSSProperties, useRef } from "react";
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
import { monthAt } from "../panes/month-item.ts";
import { taskPageAt, useOpening, usePaneItem } from "../panes/panes.tsx";
import { pageMessages } from "../routes/routes.messages.ts";
import { useReadSettings } from "../settings/vault-settings.ts";
import { DayLink } from "../vault/day-link.tsx";
import { NoNote } from "../vault/no-note.tsx";
import { DayTasks } from "./day-tasks.tsx";
import { useTaskDialog } from "./task-dialog.tsx";
import { takesTasks } from "./task-drag.tsx";
import { type TaskListProps, TaskRow } from "./task-row.tsx";
import { useTasks, useTaskStore } from "./task-store.ts";
import { TasksOffNotice } from "./tasks-off-notice.tsx";
import { tasksMessages } from "./tasks.messages.ts";
import { TurnHead } from "./turn-head.tsx";
import { useMonthRoom } from "./use-month-room.ts";
import { useTaskList } from "./use-task-list.tsx";
import "../styles/task-month.css";

/**
 * 一個月 (Month View, docs/design-system.md): the weeks a month has days in,
 * from Sunday, each day with the tasks a week has on it (`tasksInWeek`), as
 * many as there is room for. In a narrow pane and on a phone, a day only has
 * a dot, and the one chosen has its tasks under the month.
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
  const store = useTaskStore();
  const { off } = useTasks();
  const opening = useOpening();
  // Where the daily notes of the days are.
  useReadSettings();
  const { today, listed, rows, over } = useTaskList(clock);
  const { onOpenOver, dialog } = useTaskDialog(clock, rows);
  const grid = useRef<HTMLOListElement>(null);
  const { narrow, lines } = useMonthRoom(grid);
  // While the file is still being read, a task can be added: it waits for it.
  const cannot = off !== undefined && off._tag !== "NotRead" ? off : undefined;
  const list: TaskListProps = {
    ...rows,
    onOpenOver,
    saysOverdue: true,
    onGoTo: ([top]) => opening.open(taskPageAt(top?.id)),
  };
  const weeks = monthWeeks(month);
  const chosen = dayInMonth(month, props.chosen, today);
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
        onTurn={(day) => opening.turnInto({ kind: "month", month: monthOf(day) })}
      />
      {cannot !== undefined && <TasksOffNotice off={cannot} onRetry={() => void store.read()} />}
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
              tasks={tasksInWeek(listed.file, day)}
              list={list}
              lines={lines}
              choosing={
                narrow
                  ? {
                      isChosen: day === chosen,
                      onChoose: () => opening.turnInto(monthAt(month, day, today)),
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
          tasks={tasksInWeek(listed.file, chosen)}
          list={list}
          adds={cannot === undefined}
          opener={
            <DayLink day={chosen} className="month-open-day">
              {t(tasksMessages.openThisDay)}
            </DayLink>
          }
        />
      )}
      {over}
      {dialog}
    </div>
  );
};

/** A day of the month: its date, which opens it, and its tasks; or, where days are chosen, its date and a dot. */
const MonthDay = (props: {
  readonly day: Day;
  /** Whether it is of the month before or after. */
  readonly isOutside: boolean;
  readonly tasks: readonly Task[];
  readonly list: TaskListProps;
  /** How many tasks there is room for, a line each. */
  readonly lines: number;
  readonly choosing: { readonly isChosen: boolean; readonly onChoose: () => void } | undefined;
}) => {
  const { day, tasks, list, lines, choosing } = props;
  const date = dateInFull(day);
  const name =
    tasks.length === 0
      ? t(tasksMessages.dayWithoutTasks, { date })
      : t(tasksMessages.dayWithTasks, { date, count: tasks.length });
  const isToday = day === list.today;
  const current = isToday ? ({ "aria-current": "date" } as const) : {};
  const number = <span className="month-day-number">{Number(day.slice(-2))}</span>;
  // The last line says how many more there are.
  const shown = tasks.length <= lines ? tasks : tasks.slice(0, Math.max(0, lines - 1));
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
          {tasks.length > 0 && <span className="month-day-dot" />}
        </button>
      ) : (
        <>
          <DayLink day={day} className="month-day-link" aria-label={name} {...current}>
            {number}
          </DayLink>
          <ul className="month-day-tasks">
            {shown.map((task) => (
              <TaskRow key={task.id} task={task} {...list} listDay={day} />
            ))}
            {shown.length < tasks.length && (
              <li>
                <DayLink day={day} className="month-day-more">
                  {t(tasksMessages.moreOnDay, { count: tasks.length - shown.length })}
                </DayLink>
              </li>
            )}
          </ul>
        </>
      )}
    </li>
  );
};
