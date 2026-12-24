import type { ReactNode } from "react";
import { openCount, type Task } from "@kushi/core/core/tasks/index.ts";
import { type TaskListProps, TaskRow } from "./task-row.tsx";

/** A group of tasks: its name, how many of them are still open, a row for each, and what is under them. */
export const TaskGroup = (
  props: TaskListProps & {
    readonly name: string;
    readonly tasks: readonly Task[];
    readonly children?: ReactNode;
  },
) => {
  const { name, tasks, children, ...shown } = props;
  const open = openCount(tasks);
  return (
    <section className="task-group" aria-label={`${name}，${open} 個未完成`}>
      <header className="task-group-head">
        <h2 className="task-group-name">{name}</h2>
        <span className="task-group-count" aria-hidden="true">
          {open}
        </span>
      </header>
      {tasks.length > 0 && (
        <ul>
          {tasks.map((task) => (
            <TaskRow key={task.id} task={task} {...shown} />
          ))}
        </ul>
      )}
      {children}
    </section>
  );
};
