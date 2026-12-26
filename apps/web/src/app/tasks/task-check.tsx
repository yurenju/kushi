import { type Task, type TaskStatus, taskName } from "@kushi/core/core/tasks/index.ts";
import type { Message } from "@kushi/core/lib/i18n/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { taskCheckId } from "./task-focus.ts";
import { tasksMessages } from "./tasks.messages.ts";

/** What each status is called. */
export const STATUS_NAMES: Readonly<Record<TaskStatus, Message>> = {
  open: tasksMessages.openStatus,
  done: tasksMessages.doneStatus,
  cancelled: tasksMessages.cancelledStatus,
};

/**
 * A task's box, with a check once it is done and a dash once it is cancelled,
 * as a task line has. Clicked, an open task is done and any other is open again.
 */
export const TaskCheck = (props: {
  readonly task: Task;
  readonly rowId: string;
  /** Absent while tasks cannot be changed: the box is then only looked at. */
  readonly onSetStatus: ((status: TaskStatus) => void) | undefined;
}) => {
  const { task, onSetStatus } = props;
  const { status } = task;
  const title = taskName(task);
  if (onSetStatus === undefined) {
    return <span className="task-check" role="img" aria-label={t(STATUS_NAMES[status])} />;
  }
  return (
    <button
      type="button"
      id={taskCheckId(props.rowId)}
      className="task-check"
      role="checkbox"
      aria-checked={status !== "open"}
      // Checked is taken for done; a cancelled one has to say so.
      aria-label={status === "cancelled" ? t(tasksMessages.cancelledTask, { title }) : title}
      onClick={() => onSetStatus(status === "open" ? "done" : "open")}
    />
  );
};
