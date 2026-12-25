import { type ReactNode, useEffect, useMemo } from "react";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import {
  type Day,
  subtasksIn,
  type Task,
  type TasksFile,
  type TaskStatus,
} from "@kushi/core/core/tasks/index.ts";
import { useNotices } from "../notice/notices.ts";
import { usePhoneLayout } from "../shell/phone-layout.ts";
import { deleteTask } from "./delete-task.ts";
import { EditTaskSheet } from "./edit-task-sheet.tsx";
import { useFoldedTasks } from "./folded-tasks.ts";
import { rowIdOf } from "./task-focus.ts";
import { useMoveTask } from "./move-task.tsx";
import { useStatusQuestion } from "./status-question.tsx";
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
  /** What every row is shown with, but the way to where a subtask belongs. */
  readonly rows: Omit<TaskListProps, "onGoTo">;
  /** What is open over the page: the question (`useStatusQuestion`), the choice of what a task goes under (`useMoveTask`), or in the phone layout the sheet of the task being edited; to be put after the rows. */
  readonly over: ReactNode;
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
  const { ask, question } = useStatusQuestion();
  const { move, choice } = useMoveTask();
  const { inPlace, setStatus } = useTaskStatus(store, ask);
  const { editing, listed, task: edited } = useTaskEditing(store, tasks, today);
  const subtasks = useMemo(() => subtasksIn(listed.file), [listed.file]);
  const folded = useFoldedTasks();
  /** `editing.start`, those above a subtask in the row of another shown: folded, they would hide it. */
  const start: typeof editing.start = (task, within, field) => {
    if (within !== undefined) folded.unfold(subtasks.above(task).map(({ id }) => id));
    editing.start(task, within, field);
  };
  /** `task` with what was just typed in it, for what is done to it next; undefined when that could not be kept. */
  const finished = (task: Task, within: string | undefined): Task | undefined =>
    editing.finishFor(task, within)
      ? (store.getSnapshot().file.tasks.find(({ id }) => id === task.id) ?? task)
      : undefined;
  const onSetStatus = (task: Task, status: TaskStatus, within?: string) => {
    const now = finished(task, within);
    if (now !== undefined) setStatus(now, status, within);
  };
  const onDelete = (task: Task, within?: string) => {
    const now = finished(task, within);
    if (now !== undefined) deleteTask(store, notices, now, rowIdOf(task.id, within));
  };
  const onMove = (task: Task, within?: string) => {
    const now = finished(task, within);
    if (now !== undefined) move({ ...now, rowId: rowIdOf(task.id, within) });
  };
  return {
    today,
    listed,
    inPlace,
    rows: {
      today: listed.today,
      editing: { ...editing, start },
      onDelete,
      onMove,
      subtasks,
      inPlace,
      folded,
      onSetStatus: tasks.off === undefined ? onSetStatus : undefined,
    },
    over: (
      <>
        {phone && edited !== undefined && (
          <EditTaskSheet
            task={edited}
            today={today}
            editing={editing}
            onSetStatus={onSetStatus}
            onMove={onMove}
            onDelete={onDelete}
          />
        )}
        {question}
        {choice}
      </>
    ),
  };
};
