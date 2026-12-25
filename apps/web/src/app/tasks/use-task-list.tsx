import { type ReactNode, useEffect } from "react";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import type { Day, Task, TasksFile, TaskStatus } from "@kushi/core/core/tasks/index.ts";
import { useNotices } from "../notice/notices.ts";
import { usePhoneLayout } from "../shell/phone-layout.ts";
import { deleteTask } from "./delete-task.ts";
import { EditTaskSheet } from "./edit-task-sheet.tsx";
import type { TaskListProps } from "./task-row.tsx";
import { useTasks, useTaskStore } from "./task-store.ts";
import { useTaskStatus } from "./use-task-status.ts";
import { useTaskEditing } from "./use-task-editing.ts";
import { useToday } from "./use-today.ts";

/**
 * What a place that lists tasks needs, the task page or a daily note: the
 * tasks to list, read as it opens and written as it is left, and all that is
 * done to one in its row.
 */
export const useTaskList = (
  clock: Clock,
): {
  readonly today: Day;
  /** What to list, and the day it was then: as it was while one is edited (`useTaskEditing`). */
  readonly listed: { readonly file: TasksFile; readonly today: Day };
  /** The tasks finished here (`useTaskStatus`). */
  readonly inPlace: ReadonlySet<string>;
  /** What every row is shown with. */
  readonly rows: TaskListProps;
  /** In the phone layout, the sheet of the task being edited; to be put after the rows. */
  readonly sheet: ReactNode;
} => {
  const store = useTaskStore();
  const tasks = useTasks();
  const notices = useNotices();
  // Leaving does not wait for the autosave.
  useEffect(() => {
    void store.read();
    return () => void store.flush();
  }, [store]);
  const today = useToday(clock);
  const phone = usePhoneLayout();
  const { inPlace, setStatus } = useTaskStatus(store);
  const { tasks: taskEditing, listed, editing } = useTaskEditing(store, tasks, today);
  /** `task` with what was just typed in it, for what is done to it next; undefined when that could not be kept. */
  const finished = (task: Task): Task | undefined =>
    taskEditing.finish()
      ? (store.getSnapshot().file.tasks.find(({ id }) => id === task.id) ?? task)
      : undefined;
  const onSetStatus = (task: Task, status: TaskStatus) => {
    const now = finished(task);
    if (now !== undefined) setStatus(now, status);
  };
  const onDelete = (task: Task) => {
    const now = finished(task);
    if (now !== undefined) deleteTask(store, notices, now);
  };
  return {
    today,
    listed,
    inPlace,
    rows: {
      today: listed.today,
      editing: taskEditing,
      onDelete,
      onSetStatus: tasks.off === undefined ? onSetStatus : undefined,
    },
    sheet: phone && editing !== undefined && (
      <EditTaskSheet
        task={editing}
        today={today}
        editing={taskEditing}
        onSetStatus={onSetStatus}
        onDelete={onDelete}
      />
    ),
  };
};
