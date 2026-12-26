import { type ReactNode, useId, useState } from "react";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import {
  type Day,
  dayAway,
  daysOfWeek,
  type Task,
  tasksInWeek,
  weekStart,
} from "@kushi/core/core/tasks/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { dateLabel, weekdayAndDate } from "../days/day-text.ts";
import { daysMessages } from "../days/days.messages.ts";
import { BackIcon, ChevronRightIcon } from "../icons.tsx";
import { taskPageAt, useOpening } from "../panes/panes.tsx";
import { useReadSettings } from "../settings/vault-settings.ts";
import { DayLink } from "../vault/day-link.tsx";
import { AddRow } from "./add-row.tsx";
import { type TaskListProps, TaskRow } from "./task-row.tsx";
import { useTasks, useTaskStore } from "./task-store.ts";
import { TasksOffNotice } from "./tasks-off-notice.tsx";
import { tasksMessages } from "./tasks.messages.ts";
import { useTaskList } from "./use-task-list.tsx";
import "../styles/task-week.css";

/**
 * 一週 (Week View, TaskPage in docs/design-system.md): seven days from a
 * Sunday, each with the tasks planned for it (`tasksInWeek`) and a row that
 * adds one to it. It opens at the week it is, and stays at the one it shows
 * when midnight goes by.
 */
export const WeekView = (props: {
  readonly clock: Clock;
  /** The Sunday of the week gone to, if any: the page keeps it while 清單 is shown. */
  readonly turnedTo: Day | undefined;
  readonly onTurn: (first: Day) => void;
  /** What is half typed in the last row of each day, whichever week is shown. */
  readonly drafts: Map<Day, string>;
}) => {
  const { onTurn, drafts } = props;
  const store = useTaskStore();
  const { off } = useTasks();
  const opening = useOpening();
  // Where the daily notes of the days are.
  useReadSettings();
  const { today, listed, rows, over } = useTaskList(props.clock);
  const [opensAt] = useState(() => weekStart(today));
  const first = props.turnedTo ?? opensAt;
  // While the file is still being read, a task can be added: it waits for it.
  const cannot = off !== undefined && off._tag !== "NotRead" ? off : undefined;
  const list: TaskListProps = {
    ...rows,
    saysOverdue: true,
    onGoTo: ([top]) => opening.open(taskPageAt(top?.id)),
  };
  return (
    <>
      <WeekHead first={first} today={today} onTurn={onTurn} />
      {cannot !== undefined && <TasksOffNotice off={cannot} onRetry={() => void store.read()} />}
      {daysOfWeek(first).map((day) => (
        <WeekDay key={day} day={day} list={list} tasks={tasksInWeek(listed.file, day)}>
          {cannot === undefined && (
            <AddRow
              label={t(tasksMessages.addTask)}
              startsWith={drafts.get(day)}
              onType={(title) => void drafts.set(day, title)}
              onAdd={(title) => store.add(title, day) !== undefined}
            />
          )}
        </WeekDay>
      ))}
      {over}
    </>
  );
};

/** Which week it is, and the ways to others. */
const WeekHead = (props: {
  readonly first: Day;
  readonly today: Day;
  readonly onTurn: (first: Day) => void;
}) => {
  const { first, today, onTurn } = props;
  const last = daysOfWeek(first).at(-1) ?? first;
  const range = { from: dateLabel(first, today), to: dateLabel(last, today) };
  const turn = (label: string, count: number, icon: ReactNode) => {
    const other = dayAway(first, count);
    return (
      <button
        type="button"
        className="day-nav-button"
        aria-label={label}
        disabled={other === undefined}
        onClick={() => onTurn(other ?? first)}
      >
        {icon}
      </button>
    );
  };
  return (
    <header className="week-head">
      <h2 className="week-range" aria-live="polite">
        {t(tasksMessages.weekRange, range)}
      </h2>
      {turn(t(tasksMessages.previousWeek), -7, <BackIcon />)}
      <button type="button" className="week-now" onClick={() => onTurn(weekStart(today))}>
        {t(tasksMessages.thisWeek)}
      </button>
      {turn(t(tasksMessages.nextWeek), 7, <ChevronRightIcon />)}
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
      <h3 id={id} className="week-day-name">
        <DayLink day={day} className="week-day-link">
          {weekdayAndDate(day, today)}
        </DayLink>
        {day === today && <span className="week-day-today">{t(daysMessages.today)}</span>}
      </h3>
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
