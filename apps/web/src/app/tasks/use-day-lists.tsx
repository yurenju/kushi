import type { ReactNode } from "react";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import type { Day, TasksFile } from "@kushi/core/core/tasks/index.ts";
import { taskPageAt, useOpening } from "../panes/panes.tsx";
import { useReadSettings } from "../settings/vault-settings.ts";
import { useTaskDialog } from "./task-dialog.tsx";
import type { TaskListProps } from "./task-row.tsx";
import { useTasks, useTaskStore } from "./task-store.ts";
import { TasksOffNotice } from "./tasks-off-notice.tsx";
import { useTaskList } from "./use-task-list.tsx";

/** What a page of days with their tasks needs, 一週 or 一個月: a task there opens over it (`useTaskDialog`). */
export const useDayLists = (
  clock: Clock,
): {
  readonly today: Day;
  /** What to list (`useTaskList`). */
  readonly file: TasksFile;
  /** What every row is shown with. */
  readonly list: TaskListProps;
  /** Whether tasks can be added. */
  readonly adds: boolean;
  /** Why they cannot be changed, once for all the days; to be put over them. */
  readonly offNotice: ReactNode;
  /** What is open over the page, to be put after the days. */
  readonly over: ReactNode;
} => {
  const store = useTaskStore();
  const { off } = useTasks();
  const opening = useOpening();
  // Where the daily notes of the days are.
  useReadSettings();
  const { today, listed, rows, over } = useTaskList(clock);
  const { onOpenOver, dialog } = useTaskDialog(clock, rows);
  // While the file is still being read, a task can be added: it waits for it.
  const cannot = off !== undefined && off._tag !== "NotRead" ? off : undefined;
  return {
    today,
    file: listed.file,
    list: {
      ...rows,
      onOpenOver,
      saysOverdue: true,
      onGoTo: ([top]) => opening.open(taskPageAt(top?.id)),
    },
    adds: cannot === undefined,
    offNotice: cannot !== undefined && (
      <TasksOffNotice off={cannot} onRetry={() => void store.read()} />
    ),
    over: (
      <>
        {over}
        {dialog}
      </>
    ),
  };
};
