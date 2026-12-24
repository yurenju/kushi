import { type ReactNode, useEffect } from "react";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import type { Day, Task, TasksFile } from "@kushi/core/core/tasks/index.ts";
import { useNotices } from "../notice/notices.ts";
import { usePhoneLayout } from "../shell/phone-layout.ts";
import { deleteTask } from "./delete-task.ts";
import { EditTaskSheet } from "./edit-task-sheet.tsx";
import type { TaskListProps } from "./task-row.tsx";
import { useTasks, useTaskStore } from "./task-store.ts";
import { useTaskStatus } from "./use-task-status.ts";
import { useTitleEditing } from "./use-title-editing.ts";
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
  /** What to list, and the day it was then: as it was while a title is edited (`useTitleEditing`). */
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
  const { titles, listed, editing } = useTitleEditing(store, tasks, today);
  const onDelete = (task: Task) => deleteTask(store, notices, task);
  return {
    today,
    listed,
    inPlace,
    rows: {
      today: listed.today,
      titles,
      onDelete,
      onSetStatus: tasks.off === undefined ? setStatus : undefined,
    },
    sheet: phone && editing !== undefined && (
      <EditTaskSheet
        task={editing}
        today={today}
        titles={titles}
        onSetStatus={setStatus}
        onDelete={onDelete}
      />
    ),
  };
};
