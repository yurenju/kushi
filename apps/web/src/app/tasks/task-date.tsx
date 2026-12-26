import { flushSync } from "react-dom";
import { type Day, type Task, taskName } from "@kushi/core/core/tasks/index.ts";
import { focusAndShow } from "../shell/page-focus.ts";
import { DayButton } from "./day-choice.tsx";
import { besideRow, focusOnTasks } from "./task-focus.ts";
import { useTasks, useTaskStore } from "./task-store.ts";
import { dayLabel } from "../days/day-text.ts";
import { daysMessages } from "../days/days.messages.ts";
import { t } from "../../lib/i18n/index.ts";
import { tasksMessages } from "./tasks.messages.ts";

const buttonIdOf = (rowId: string): string => `${rowId}-date`;

/** Whether `task` is planned for `day`, gone by, and still to do. */
export const isOverdueOn = (task: Task, day: Day | undefined, today: Day): boolean =>
  task.day !== null && task.day === day && task.status === "open" && day < today;

/** The day a task is on, as `dayLabel` says it; nothing for a task on no day. */
export const TaskDay = (props: {
  readonly task: Task;
  readonly today: Day;
  /** Whether its day is over the list, which has only to say that it is overdue. */
  readonly overdueHere?: boolean;
}) => {
  const { today } = props;
  const { day, status } = props.task;
  if (day === null) return null;
  return (
    <time dateTime={day} data-overdue={status === "open" && day < today}>
      {props.overdueHere === true ? t(daysMessages.overdueThere) : dayLabel(day, today, status)}
    </time>
  );
};

/**
 * The day a task is on (`TaskDay`). For an open task it is a
 * button that opens the choice of another; for a finished one, or while
 * tasks cannot be changed, only text, and nothing for a task on no day. In a
 * list of one day (`listDay`), a task on it says its day only to be changed:
 * while the row is pointed at or has the keyboard's focus, as ⋯ does.
 */
export const TaskDate = (props: {
  readonly task: Task;
  readonly rowId: string;
  readonly today: Day;
  readonly listDay?: Day | undefined;
  /** As in `TaskListProps`. */
  readonly saysOverdue?: boolean | undefined;
  /** What is to be done first as another day is chosen; the day stays when it gives false. */
  readonly beforeChange: () => boolean;
}) => {
  const { task, rowId, today } = props;
  const { day, status } = task;
  const store = useTaskStore();
  const { off } = useTasks();
  const overdueHere = props.saysOverdue === true && isOverdueOn(task, props.listDay, today);
  const isKnown = day === props.listDay && !overdueHere;
  const time = day !== null && <TaskDay task={task} today={today} overdueHere={overdueHere} />;
  if (status !== "open" || off !== undefined) {
    return time && !isKnown && <span className="task-date">{time}</span>;
  }
  return (
    <DayButton
      id={buttonIdOf(rowId)}
      className={isKnown ? "task-date task-date-known" : "task-date"}
      label={
        day === null
          ? t(tasksMessages.setDateOf, { title: taskName(task) })
          : t(tasksMessages.dateOf, { day: dayLabel(day, today, status), title: taskName(task) })
      }
      today={today}
      day={day}
      onChoose={(chosen) => {
        if (!props.beforeChange()) return;
        const beside = besideRow(rowId);
        // Drawn at once: in another group it is another button that takes the focus.
        flushSync(() => store.change(task.id, { day: chosen }));
        const date = document.getElementById(buttonIdOf(rowId));
        // On another day now than the list's, its row is gone.
        if (date === null) focusOnTasks(beside);
        else focusAndShow(date);
      }}
    >
      {time || t(tasksMessages.setDate)}
    </DayButton>
  );
};
