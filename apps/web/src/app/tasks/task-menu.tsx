import { type Task, type TaskStatus, taskName } from "@kushi/core/core/tasks/index.ts";
import { MoreIcon } from "../icons.tsx";
import {
  CancelTaskIcon,
  DeleteIcon,
  LinkFolderIcon,
  MoveUnderIcon,
  ReopenTaskIcon,
  UnlinkFolderIcon,
} from "../menu-icons.tsx";
import { type ActionItem, ItemsMenuButton } from "../shell/menu-button.tsx";
import { t } from "../../lib/i18n/index.ts";
import type { TaskListProps } from "./task-row.tsx";
import { taskFoldersMessages } from "./task-folders.messages.ts";
import { tasksMessages } from "./tasks.messages.ts";

/** What is done to a task less often than finishing it: 標成已取消 or 改回未完成, 移到…底下, 連結目錄… or 取消連結目錄, and 刪除. */
const taskActions = (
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
      ? { label: t(tasksMessages.reopen), icon: ReopenTaskIcon, run: () => run.onSetStatus("open") }
      : {
          label: t(tasksMessages.markCancelled),
          icon: CancelTaskIcon,
          run: () => run.onSetStatus("cancelled"),
        },
    { label: t(tasksMessages.moveUnder), icon: MoveUnderIcon, run: run.onMove },
    task.folder === null
      ? { label: t(taskFoldersMessages.link), icon: LinkFolderIcon, run: run.onLink }
      : { label: t(taskFoldersMessages.unlink), icon: UnlinkFolderIcon, run: run.onUnlink },
  ],
  [{ label: t(tasksMessages.delete), icon: DeleteIcon, danger: true, run: run.onDelete }],
];

/** A task's ⋯ and its menu (`taskActions`). */
export const TaskMenu = (props: {
  /** The button's class, where it is not in a row. */
  readonly className?: string | undefined;
  readonly task: Task;
  readonly onSetStatus: (status: TaskStatus) => void;
  readonly onMove: () => void;
  readonly onLink: () => void;
  readonly onUnlink: () => void;
  readonly onDelete: () => void;
}) => (
  <ItemsMenuButton
    className={props.className ?? "task-more"}
    label={t(tasksMessages.menuOf)}
    sheetLabel={t(tasksMessages.menuOf)}
    sheetTitle={taskName(props.task)}
    groups={taskActions(props.task, props)}
  >
    <MoreIcon />
  </ItemsMenuButton>
);

/** What is in the menu of the task a page is of, doing what the rows there do. */
export const menuOfTask = (task: Task, list: Omit<TaskListProps, "onGoTo">) =>
  taskActions(task, {
    onSetStatus: (status) => list.onSetStatus?.(task, status),
    onMove: () => list.onMove(task),
    onLink: () => list.folders.onLink(task),
    onUnlink: () => list.folders.onUnlink(task),
    onDelete: () => list.onDelete(task),
  });

/** The ⋯ of the task a page is of (`menuOfTask`). */
export const MenuOfTask = (props: {
  readonly className?: string;
  readonly task: Task;
  readonly list: Omit<TaskListProps, "onGoTo">;
}) => {
  const { task, list } = props;
  return (
    <TaskMenu
      className={props.className}
      task={task}
      onSetStatus={(status) => list.onSetStatus?.(task, status)}
      onMove={() => list.onMove(task)}
      onLink={() => list.folders.onLink(task)}
      onUnlink={() => list.folders.onUnlink(task)}
      onDelete={() => list.onDelete(task)}
    />
  );
};
