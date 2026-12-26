import { useRouteContext } from "@tanstack/react-router";
import { useEffect, useEffectEvent, useMemo, useState } from "react";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import { groupTasks, type Task } from "@kushi/core/core/tasks/index.ts";
import { taskPageAt, useMayTakeFocus, useOpening, usePaneItem } from "../panes/panes.tsx";
import { taskPageWith } from "../panes/task-page-item.ts";
import { useHeadingFocus } from "../shell/page-focus.ts";
import { FinishedTasks } from "./finished-tasks.tsx";
import { NewTask } from "./new-task.tsx";
import { TaskGroup } from "./task-group.tsx";
import { useTasks } from "./task-store.ts";
import { lastTaskView, rememberTaskView, type TaskView, taskViewOf } from "./task-view.ts";
import { TaskViewChoice } from "./task-view-choice.tsx";
import { useTaskList } from "./use-task-list.tsx";
import { WeekView } from "./week-view.tsx";
import "../styles/tasks.css";
import { t } from "../../lib/i18n/index.ts";
import { daysMessages } from "../days/days.messages.ts";
import { tasksMessages } from "./tasks.messages.ts";

/**
 * The task page (任務頁, TaskPage in docs/design-system.md), its tasks shown
 * as 清單 or 一週 (`TaskView`). Which one is of the pane, and stays with it;
 * where nothing says, it is the one last chosen on this device.
 */
export const TaskPage = () => {
  const { clock } = useRouteContext({ from: "__root__" });
  const { params } = usePaneItem();
  const heading = useHeadingFocus<HTMLHeadingElement>();
  const opening = useOpening();
  const asked = params?.["open"] === undefined ? taskViewOf(params?.["view"]) : "list";
  const [last] = useState(lastTaskView);
  const view = asked ?? last;
  const show = useEffectEvent((next: TaskView) =>
    opening.turnInto(taskPageWith({ ...params, view: next })),
  );
  useEffect(() => {
    // Said from then on: another pane's choice does not change this one's when the app opens again.
    if (asked === undefined) show(last);
  }, [asked, last]);
  const choose = (next: TaskView) => {
    rememberTaskView(next);
    opening.turnInto(taskPageWith({ ...params, view: next }));
  };
  return (
    <div className="task-page" data-view={view}>
      <div className="task-page-head">
        <h1 ref={heading}>{t(tasksMessages.title)}</h1>
        <TaskViewChoice view={view} onChoose={choose} />
      </div>
      {view === "week" ? <WeekView clock={clock} /> : <TaskGroups clock={clock} />}
    </div>
  );
};

/**
 * 清單: what adds tasks (`NewTask`), then 今天, 之後, 沒排日期 and 已完成,
 * each only while it has any.
 */
const TaskGroups = (props: { readonly clock: Clock }) => {
  /** The ID of a task to open as the page does, for who comes from one of its subtasks. */
  const wanted = usePaneItem().params?.["open"];
  const { today, listed, inPlace, rows, over } = useTaskList(props.clock);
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
    opening.turnInto(taskPageAt(undefined));
    if (opens) queueMicrotask(() => openWanted(wanted));
  }, [wanted, isRead, opening, mayTakeFocus]);
  return (
    <>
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
    </>
  );
};
