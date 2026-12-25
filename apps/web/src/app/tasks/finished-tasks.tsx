import { useId } from "react";
import { type Day, localDay, statusSince, type Task } from "@kushi/core/core/tasks/index.ts";
import { ChevronRightIcon } from "../icons.tsx";
import { type TaskListProps, TaskRow } from "./task-row.tsx";
import { dateLabel } from "../days/day-text.ts";
import { t } from "../../lib/i18n/index.ts";
import { tasksMessages } from "./tasks.messages.ts";

/** 已完成, at the end of the task page: the done and cancelled tasks, closed until it is opened. */
export const FinishedTasks = (
  props: TaskListProps & {
    readonly tasks: readonly Task[];
    readonly open: boolean;
    readonly onOpen: (open: boolean) => void;
  },
) => {
  const { tasks, open, onOpen, ...shown } = props;
  const listId = useId();
  if (tasks.length === 0) return null;
  return (
    <section className="task-group finished-tasks" aria-label={t(tasksMessages.finishedGroup)}>
      <h2 className="task-group-name">
        <button
          type="button"
          className="finished-tasks-toggle"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          onClick={() => onOpen(!open)}
        >
          <ChevronRightIcon />
          {t(tasksMessages.finishedGroup)}
        </button>
      </h2>
      {open && (
        <ul id={listId}>
          {tasks.map((task) => (
            <TaskRow
              key={task.id}
              task={task}
              {...shown}
              insteadOfDate={<FinishedDay task={task} today={shown.today} />}
            />
          ))}
        </ul>
      )}
    </section>
  );
};

/** The day a task was done or cancelled, and which of the two. */
export const FinishedDay = (props: { readonly task: Task; readonly today: Day }) => {
  const { task, today } = props;
  const day = localDay(statusSince(task));
  const isCancelled = task.status === "cancelled";
  return (
    <time className="task-finished-day" dateTime={day}>
      {day === today
        ? t(isCancelled ? tasksMessages.cancelledToday : tasksMessages.doneToday)
        : t(isCancelled ? tasksMessages.cancelledOn : tasksMessages.doneOn, {
            date: dateLabel(day, today),
          })}
    </time>
  );
};
