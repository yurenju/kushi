import { type ReactNode, useEffect, useMemo } from "react";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import {
  type Day,
  subtasksIn,
  type Task,
  type TasksFile,
  type TaskStatus,
} from "@kushi/core/core/tasks/index.ts";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { useNotices } from "../notice/notices.ts";
import { useOpening } from "../panes/panes.tsx";
import { taggedTasksAt } from "../panes/task-page-item.ts";
import { usePhoneLayout } from "../shell/phone-layout.ts";
import { deleteTask } from "./delete-task.ts";
import { EditTaskSheet } from "./edit-task-sheet.tsx";
import { useFoldedTasks } from "./folded-tasks.ts";
import { rowIdOf, useTaskPlace } from "./task-focus.ts";
import { useMoveTask } from "./move-task.tsx";
import { useFolderStates } from "./linked-folders.ts";
import { useStatusQuestion } from "./status-question.tsx";
import type { TaskListProps } from "./task-row.tsx";
import { useTasks, useTaskStore } from "./task-store.ts";
import { useLinkFolder } from "./use-link-folder.tsx";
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
  /** The ID of the task the page itself is of (專案畫面), if any: edited there, it needs no sheet. */
  pageOf?: string,
): {
  readonly today: Day;
  /** What to list, and the day it was then: as it was while one is edited (`useTaskEditing`). */
  readonly listed: { readonly file: TasksFile; readonly today: Day };
  /** The tasks finished here (`useTaskStatus`). */
  readonly inPlace: ReadonlySet<string>;
  /** What every row is shown with, but the way to where a subtask belongs. */
  readonly rows: Omit<TaskListProps, "onGoTo">;
  /** As `useLinkFolder` has it. */
  readonly moveIn: ReturnType<typeof useLinkFolder>["moveIn"];
  /** What is open over the page: the question (`useStatusQuestion`), the choice of what a task goes under (`useMoveTask`) or is linked to (`useLinkFolder`), or in the phone layout the sheet of the task being edited; to be put after the rows. */
  readonly over: ReactNode;
} => {
  const place = useTaskPlace();
  const store = useTaskStore();
  const tasks = useTasks();
  const notices = useNotices();
  const opening = useOpening();
  // Leaving does not wait for the autosave.
  useEffect(() => {
    void store.read();
    return () => void store.flush();
  }, [store]);
  const today = useToday(clock);
  const phone = usePhoneLayout();
  const { ask, question } = useStatusQuestion();
  const { move, choice } = useMoveTask();
  const { link, unlink, moveIn, openMainNote, sayBeingLinked, dialogs } = useLinkFolder();
  const stateOf = useFolderStates();
  const { inPlace, setStatus } = useTaskStatus(store, tasks, ask, place);
  const { editing, listed, task: edited } = useTaskEditing(store, tasks, today, place);
  const subtasks = useMemo(() => subtasksIn(listed.file), [listed.file]);
  const folded = useFoldedTasks();
  /** `editing.start`, those above a subtask in the row of another shown: folded, they would hide it. */
  const start: typeof editing.start = (task, within, field) => {
    if (sayBeingLinked(task)) return;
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
    if (now !== undefined) deleteTask(store, notices, now, rowIdOf(place, task.id, within));
  };
  const onMove = (task: Task, within?: string) => {
    const now = finished(task, within);
    if (now !== undefined) move({ ...now, rowId: rowIdOf(place, task.id, within) });
  };
  const onLink: TaskListProps["folders"]["onLink"] = (task, within, folder) => {
    if (sayBeingLinked(task)) return;
    const now = finished(task, within);
    if (now !== undefined) link(now, rowIdOf(place, task.id, within), folder);
  };
  const onUnlink = (task: Task, within?: string) => {
    const now = finished(task, within);
    if (now !== undefined) unlink(now);
  };
  const onOpen = (mainNote: NotePath, beside?: boolean) => {
    // Not kept, what is typed in an open row would go with the page.
    if (editing.keepTyped()) openMainNote(mainNote, beside);
  };
  const onTag: TaskListProps["onTag"] = (tag, beside) => {
    if (beside) opening.openBeside(taggedTasksAt(tag));
    else if (editing.keepTyped()) opening.open(taggedTasksAt(tag));
  };
  const folders = { stateOf, onOpen, onLink, onUnlink };
  const rows: Omit<TaskListProps, "onGoTo"> = {
    place,
    today: listed.today,
    editing: { ...editing, start },
    onDelete,
    onMove,
    onTag,
    folders,
    subtasks,
    inPlace,
    folded,
    onSetStatus: tasks.off === undefined ? onSetStatus : undefined,
  };
  return {
    today,
    listed,
    inPlace,
    rows,
    moveIn,
    over: (
      <>
        {phone && edited !== undefined && edited.id !== pageOf && (
          <EditTaskSheet
            task={edited}
            within={editing.openId === edited.id ? undefined : editing.openId}
            today={today}
            pageOf={pageOf}
            rows={rows}
          />
        )}
        {question}
        {choice}
        {dialogs}
      </>
    ),
  };
};
