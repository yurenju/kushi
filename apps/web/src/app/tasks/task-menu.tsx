import { type Task, type TaskStatus, taskName } from "@kushi/core/core/tasks/index.ts";
import { MoreIcon } from "../icons.tsx";
import { type ActionItem, ItemsMenuButton } from "../shell/menu-button.tsx";
import { t } from "../../lib/i18n/index.ts";
import { taskFoldersMessages } from "./task-folders.messages.ts";
import { tasksMessages } from "./tasks.messages.ts";

/** What is done to a task less often than finishing it: 標成已取消 or 改回未完成, 移到…底下, 連結目錄… or 取消連結目錄, and 刪除. */
export const taskActions = (
  task: Task,
  run: {
    readonly onSetStatus: (status: TaskStatus) => void;
    readonly onMove: () => void;
    readonly onLink: () => void;
    readonly onUnlink: () => void;
    readonly onDelete: () => void;
  },
): readonly (readonly ActionItem[])[] => [
  [
    task.status === "cancelled"
      ? { label: t(tasksMessages.reopen), run: () => run.onSetStatus("open") }
      : { label: t(tasksMessages.markCancelled), run: () => run.onSetStatus("cancelled") },
    { label: t(tasksMessages.moveUnder), run: run.onMove },
    task.folder === null
      ? { label: t(taskFoldersMessages.link), run: run.onLink }
      : { label: t(taskFoldersMessages.unlink), run: run.onUnlink },
  ],
  [{ label: t(tasksMessages.delete), danger: true, run: run.onDelete }],
];

/** A task's ⋯ and its menu (`taskActions`). The phone layout has them in the task's sheet instead. */
export const TaskMenu = (props: {
  readonly task: Task;
  readonly onSetStatus: (status: TaskStatus) => void;
  readonly onMove: () => void;
  readonly onLink: () => void;
  readonly onUnlink: () => void;
  readonly onDelete: () => void;
}) => (
  <ItemsMenuButton
    className="task-more"
    label={t(tasksMessages.menuOf)}
    sheetLabel={t(tasksMessages.menuOf)}
    sheetTitle={taskName(props.task)}
    groups={taskActions(props.task, props)}
  >
    <MoreIcon />
  </ItemsMenuButton>
);
