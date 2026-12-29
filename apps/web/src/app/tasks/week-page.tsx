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
import { taskPageAt, useOpening, usePaneItem } from "../panes/panes.tsx";
import { pageMessages } from "../routes/routes.messages.ts";
import { useReadSettings } from "../settings/vault-settings.ts";
import { NoNote } from "../vault/no-note.tsx";
import { DayTasks } from "./day-tasks.tsx";
import { useTaskDialog } from "./task-dialog.tsx";
import type { TaskListProps } from "./task-row.tsx";
import { useTasks, useTaskStore } from "./task-store.ts";
import { TasksOffNotice } from "./tasks-off-notice.tsx";
import { tasksMessages } from "./tasks.messages.ts";
import { TurnHead } from "./turn-head.tsx";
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
          <DayTasks
            key={day}
            day={day}
            list={list}
            tasks={tasksInWeek(listed.file, day)}
            adds={cannot === undefined}
          />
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
  const first = weekStart(day);
  const last = daysOfWeek(first).at(-1) ?? first;
  return (
    <TurnHead
      title={t(tasksMessages.weekRange, {
        from: dateLabel(first, today),
        to: dateLabel(last, today),
      })}
      previous={{ label: t(tasksMessages.previousWeek), to: weekAway(day, -1) }}
      now={{ label: t(tasksMessages.thisWeek), to: today }}
      next={{ label: t(tasksMessages.nextWeek), to: weekAway(day, 1) }}
      onTurn={onTurn}
    />
  );
};
