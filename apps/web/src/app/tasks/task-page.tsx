import type { Clock } from "@kushi/core/core/saving/index.ts";
import { groupTasks } from "@kushi/core/core/tasks/index.ts";
import { useHeadingFocus } from "../shell/page-focus.ts";
import { FinishedTasks } from "./finished-tasks.tsx";
import { NewTask } from "./new-task.tsx";
import { TaskGroup } from "./task-group.tsx";
import { useTaskList } from "./use-task-list.tsx";
import "../styles/tasks.css";

/**
 * The task page (任務頁, TaskPage in docs/design-system.md): what
 * adds tasks (`NewTask`), then 今天, 之後, 沒排日期 and 已完成, each only while it has any.
 */
export const TaskPage = (props: {
  /** Says what today is, and when the next day begins. */
  readonly clock: Clock;
}) => {
  const heading = useHeadingFocus<HTMLHeadingElement>();
  const { today, listed, inPlace, rows, sheet } = useTaskList(props.clock);
  const groups = groupTasks(listed.file, listed.today, inPlace);
  return (
    <div className="task-page">
      <h1 ref={heading}>任務</h1>
      <NewTask today={today} />
      {groups.today.length > 0 && <TaskGroup name="今天" tasks={groups.today} {...rows} />}
      {groups.later.length > 0 && <TaskGroup name="之後" tasks={groups.later} {...rows} />}
      {groups.undated.length > 0 && <TaskGroup name="沒排日期" tasks={groups.undated} {...rows} />}
      <FinishedTasks tasks={groups.finished} {...rows} />
      {sheet}
    </div>
  );
};
