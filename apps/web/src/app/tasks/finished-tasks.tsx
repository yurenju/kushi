import { useId } from "react";
import type { Task } from "@kushi/core/core/tasks/index.ts";
import { ChevronRightIcon } from "../icons.tsx";
import { type TaskListProps, TaskRow } from "./task-row.tsx";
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
            <TaskRow key={task.id} task={task} {...shown} />
          ))}
        </ul>
      )}
    </section>
  );
};
