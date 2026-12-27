import { type ReactNode, useEffect, useEffectEvent, useLayoutEffect, useMemo } from "react";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import {
  type Day,
  subtasksIn,
  type Task,
  type TasksFile,
  type TaskStatus,
} from "@kushi/core/core/tasks/index.ts";
import { useNotices } from "../notice/notices.ts";
import { taskPageAt, useOpening } from "../panes/panes.tsx";
import { taggedTasksAt } from "../panes/task-page-item.ts";
import { usePhoneLayout } from "../shell/phone-layout.ts";
import { deleteTask } from "./delete-task.ts";
import { useFoldedTasks } from "./folded-tasks.ts";
import { rowIdOf, useTaskPlace } from "./task-focus.ts";
import { useMoveTask } from "./move-task.tsx";
import { useRowLeft } from "./row-left.ts";
import { useFolderStates } from "./linked-folders.ts";
import { useStatusQuestion } from "./status-question.tsx";
import type { TaskListProps } from "./task-row.tsx";
import { useTasks, useTaskStore } from "./task-store.ts";
import { useLinkFolder } from "./use-link-folder.tsx";
import { useFinishedHere, useTaskStatus } from "./use-task-status.ts";
import { useTaskEditing } from "./use-task-editing.ts";
import { useToday } from "./use-today.ts";

/**
 * What a place that lists tasks needs, the task page or a daily note: the
 * tasks to list, read as it opens and written as it is left, and all that is
 * done to one in its row.
 */
export const useTaskList = (
  clock: Clock,
  options: {
    /** The ID of the task the page itself is of (專案畫面, 任務內頁), if any: it is no row there. */
    readonly pageOf?: string;
    /** The tasks finished here (`useFinishedHere`), when who shows the list keeps them for longer than that. */
    readonly inPlace?: ReadonlySet<string>;
    /** The ID of the task the page came to be there for: its own page takes this one's place again as the window gets narrow. */
    readonly cameFor?: string | undefined;
    /** What links tasks to folders, when who shows the list keeps its dialog open for longer than that; it is not in `over` then. */
    readonly linking?: ReturnType<typeof useLinkFolder>;
  } = {},
): {
  readonly today: Day;
  /** What to list, and the day it was then: as it was while one is edited (`useTaskEditing`). */
  readonly listed: { readonly file: TasksFile; readonly today: Day };
  /** The tasks finished here (`useFinishedHere`). */
  readonly inPlace: ReadonlySet<string>;
  /** What every row is shown with, but the way to where a subtask belongs. */
  readonly rows: Omit<TaskListProps, "onGoTo">;
  /** As `useLinkFolder` has it. */
  readonly moveIn: ReturnType<typeof useLinkFolder>["moveIn"];
  /** What is open over the page: the question (`useStatusQuestion`), the choice of what a task goes under (`useMoveTask`) or is linked to (`useLinkFolder`); to be put after the rows. */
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
  const linkingHere = useLinkFolder();
  const { link, unlink, moveIn, openMainNote, sayBeingLinked } = options.linking ?? linkingHere;
  const stateOf = useFolderStates();
  const finishedHere = useFinishedHere(tasks);
  const inPlace = options.inPlace ?? finishedHere;
  const setStatus = useTaskStatus(store, ask, place);
  const leaveRow = useRowLeft(place);
  const { editing, listed } = useTaskEditing(store, tasks, today, place);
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
  const onOpen: TaskListProps["folders"]["onOpen"] = (mainNote, beside, from) => {
    // Not kept, what is typed in an open row would go with the page.
    if (!editing.keepTyped()) return;
    if (from !== undefined && beside !== true) leaveRow(from.task.id, from.within);
    openMainNote(mainNote, beside);
  };
  const onTag: TaskListProps["onTag"] = (tag, beside) => {
    if (beside) opening.openBeside(taggedTasksAt(tag));
    else if (editing.keepTyped()) opening.open(taggedTasksAt(tag));
  };
  const onOpenPage: TaskListProps["onOpenPage"] = (task, from) => {
    if (sayBeingLinked(task)) return;
    // What could not be kept is there again on coming back (`HalfEdited`).
    editing.keepTyped();
    leaveRow(from.task.id, from.within);
    opening.open(taskPageAt(task.id));
  };
  // The open row has no room as the window gets narrow: the task goes on on its page.
  const goOnNarrow = useEffectEvent(() => {
    const id = editing.taskId ?? editing.openId;
    if (id === undefined || id === options.pageOf) return;
    const { openId } = editing;
    editing.handOver();
    if (id === options.cameFor) opening.turnInto(taskPageAt(id));
    else {
      if (openId === undefined || openId === options.pageOf) leaveRow(id, openId);
      else leaveRow(openId);
      opening.open(taskPageAt(id));
    }
  });
  useLayoutEffect(() => {
    if (phone) goOnNarrow();
  }, [phone]);
  const folders = { stateOf, onOpen, onLink, onUnlink };
  const rows: Omit<TaskListProps, "onGoTo"> = {
    place,
    today: listed.today,
    editing: { ...editing, start },
    onOpenPage,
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
        {question}
        {choice}
        {linkingHere.dialogs}
      </>
    ),
  };
};
