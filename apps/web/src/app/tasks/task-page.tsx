import { useRouteContext } from "@tanstack/react-router";
import { useEffect, useEffectEvent, useMemo, useState } from "react";
import { groupTasks, type Task } from "@kushi/core/core/tasks/index.ts";
import { useMayTakeFocus, useOpening, usePaneItem } from "../panes/panes.tsx";
import { useHeadingFocus } from "../shell/page-focus.ts";
import { FinishedTasks } from "./finished-tasks.tsx";
import { NewTask } from "./new-task.tsx";
import { TaskGroup } from "./task-group.tsx";
import { useTasks } from "./task-store.ts";
import { useTaskList } from "./use-task-list.tsx";
import "../styles/tasks.css";
import { t } from "../../lib/i18n/index.ts";
import { daysMessages } from "../days/days.messages.ts";
import { tasksMessages } from "./tasks.messages.ts";

/**
 * The task page (任務頁, TaskPage in docs/design-system.md): what
 * adds tasks (`NewTask`), then 今天, 之後, 沒排日期 and 已完成, each only while it has any.
 */
export const TaskPage = () => {
  const { clock } = useRouteContext({ from: "__root__" });
  /** The ID of a task to open as the page does, for who comes from one of its subtasks. */
  const wanted = usePaneItem().params?.["open"];
  const heading = useHeadingFocus<HTMLHeadingElement>();
  const { today, listed, inPlace, rows, over } = useTaskList(clock);
  const { subtasks } = rows;
  const groups = useMemo(
    () => groupTasks(listed.file, listed.today, inPlace, subtasks),
    [listed, inPlace, subtasks],
  );
  const [finishedOpen, setFinishedOpen] = useState(false);

  const openTask = (task: Task) => {
    // Its row is to be there for the focus.
    if (groups.finished.some(({ id }) => id === task.id)) setFinishedOpen(true);
    rows.editing.start(task);
  };
  const list = {
    ...rows,
    onGoTo: ([top]: readonly Task[]) => {
      if (top !== undefined) openTask(top);
    },
  };
  const { file, off } = useTasks();
  const opening = useOpening();
  const mayTakeFocus = useMayTakeFocus();
  const isRead = off?._tag !== "NotRead";
  const openWanted = useEffectEvent((id: string) => {
    const task = file.tasks.find((one) => one.id === id && !one.deleted);
    if (task !== undefined) openTask(task);
  });
  useEffect(() => {
    if (wanted === undefined || !isRead) return;
    // Open, it has the focus: not for who went on in another pane before this one was there.
    const opens = mayTakeFocus();
    // Only once: not again for who comes back to the page, nor in a pane split off it.
    opening.turnInto({ kind: "tasks" });
    if (opens) queueMicrotask(() => openWanted(wanted));
  }, [wanted, isRead, opening, mayTakeFocus]);
  return (
    <div className="task-page">
      <h1 ref={heading}>{t(tasksMessages.title)}</h1>
      <NewTask today={today} />
      {groups.today.length > 0 && (
        <TaskGroup name={t(daysMessages.today)} tasks={groups.today} {...list} />
      )}
      {groups.later.length > 0 && (
        <TaskGroup name={t(tasksMessages.laterGroup)} tasks={groups.later} {...list} />
      )}
      {groups.undated.length > 0 && (
        <TaskGroup name={t(tasksMessages.undatedGroup)} tasks={groups.undated} {...list} />
      )}
      <FinishedTasks
        tasks={groups.finished}
        open={finishedOpen}
        onOpen={setFinishedOpen}
        {...list}
      />
      {over}
    </div>
  );
};
