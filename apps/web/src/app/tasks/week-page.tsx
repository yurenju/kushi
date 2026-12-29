import { useRouteContext } from "@tanstack/react-router";
import { type ReactNode, useId } from "react";
import {
  type Day,
  daysOfWeek,
  isDay,
  type Task,
  tasksInWeek,
  weekAway,
  weekStart,
} from "@kushi/core/core/tasks/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { dateLabel, weekdayAndDate, weekdayShort } from "../days/day-text.ts";
import { daysMessages } from "../days/days.messages.ts";
import { BackIcon, ChevronRightIcon } from "../icons.tsx";
import { taskPageAt, useOpening, usePaneItem } from "../panes/panes.tsx";
import { pageMessages } from "../routes/routes.messages.ts";
import { useReadSettings } from "../settings/vault-settings.ts";
import { useHeadingFocus } from "../shell/page-focus.ts";
import { DayLink } from "../vault/day-link.tsx";
import { NoNote } from "../vault/no-note.tsx";
import { AddRow } from "./add-row.tsx";
import { useTaskDialog } from "./task-dialog.tsx";
import { type TaskListProps, TaskRow } from "./task-row.tsx";
import { useTasks, useTaskStore } from "./task-store.ts";
import { TasksOffNotice } from "./tasks-off-notice.tsx";
import { tasksMessages } from "./tasks.messages.ts";
import { useTaskList } from "./use-task-list.tsx";
import "../styles/task-week.css";

/**
 * 一週 (Week View, docs/design-system.md): the seven days from a Sunday that
 * the day the pane is at is among, each with the tasks planned for it
 * (`tasksInWeek`) and a row that adds one to it. Beside one another in a wide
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
  const store = useTaskStore();
  const { off } = useTasks();
  const opening = useOpening();
  // Where the daily notes of the days are.
  useReadSettings();
  const { today, listed, rows, over } = useTaskList(clock);
  const { onOpenOver, dialog } = useTaskDialog(clock, rows);
  // While the file is still being read, a task can be added: it waits for it.
  const cannot = off !== undefined && off._tag !== "NotRead" ? off : undefined;
  const list: TaskListProps = {
    ...rows,
    onOpenOver,
    saysOverdue: true,
    onGoTo: ([top]) => opening.open(taskPageAt(top?.id)),
  };
  return (
    <div className="task-page week-page">
      <WeekHead
        day={props.day}
        today={today}
        // The weeks gone over are not pages to go back to.
        onTurn={(day) => opening.turnInto({ kind: "week", day })}
      />
      {cannot !== undefined && <TasksOffNotice off={cannot} onRetry={() => void store.read()} />}
      <div className="week-days">
        {daysOfWeek(weekStart(props.day)).map((day) => (
          <WeekDay key={day} day={day} list={list} tasks={tasksInWeek(listed.file, day)}>
            {cannot === undefined && (
              <AddRow
                label={t(tasksMessages.addTask)}
                startsWith={store.newTasks.get(day)}
                onType={(title) => store.newTasks.set(day, title)}
                onAdd={(title) => store.add(title, day) !== undefined}
              />
            )}
          </WeekDay>
        ))}
      </div>
      {over}
      {dialog}
    </div>
  );
};

/** Which week it is, and the ways to others: to the same day of the week there. */
const WeekHead = (props: {
  readonly day: Day;
  readonly today: Day;
  readonly onTurn: (day: Day) => void;
}) => {
  const { day, today, onTurn } = props;
  const heading = useHeadingFocus<HTMLHeadingElement>();
  const first = weekStart(day);
  const last = daysOfWeek(first).at(-1) ?? first;
  const range = { from: dateLabel(first, today), to: dateLabel(last, today) };
  const turn = (label: string, count: 1 | -1, icon: ReactNode) => {
    const other = weekAway(day, count);
    return (
      <button
        type="button"
        className="day-nav-button"
        aria-label={label}
        disabled={other === undefined}
        onClick={() => onTurn(other ?? day)}
      >
        {icon}
      </button>
    );
  };
  return (
    <header className="week-head">
      <h1 ref={heading} className="week-range" aria-live="polite">
        {t(tasksMessages.weekRange, range)}
      </h1>
      {turn(t(tasksMessages.previousWeek), -1, <BackIcon />)}
      <button type="button" className="week-now" onClick={() => onTurn(today)}>
        {t(tasksMessages.thisWeek)}
      </button>
      {turn(t(tasksMessages.nextWeek), 1, <ChevronRightIcon />)}
    </header>
  );
};

/** A day of the week: its name, which opens its daily note, its tasks, and what is under them. */
const WeekDay = (props: {
  readonly day: Day;
  readonly tasks: readonly Task[];
  readonly list: TaskListProps;
  readonly children: ReactNode;
}) => {
  const { day, tasks, list } = props;
  const { today } = list;
  const id = useId();
  return (
    <section
      className="week-day"
      data-when={day < today ? "past" : day === today ? "today" : undefined}
      aria-labelledby={id}
    >
      <h2 id={id} className="week-day-name">
        <DayLink day={day} className="week-day-link" aria-label={weekdayAndDate(day, today)}>
          {/* The first in columns, where there is no room for the second. */}
          <span className="week-day-short">
            <span className="week-day-weekday">{weekdayShort(day)}</span>
            <span className="week-day-number">{Number(day.slice(-2))}</span>
          </span>
          <span className="week-day-long">{weekdayAndDate(day, today)}</span>
        </DayLink>
        {day === today && <span className="week-day-today">{t(daysMessages.today)}</span>}
      </h2>
      {tasks.length > 0 && (
        <ul>
          {tasks.map((task) => (
            <TaskRow key={task.id} task={task} {...list} listDay={day} />
          ))}
        </ul>
      )}
      {props.children}
    </section>
  );
};
