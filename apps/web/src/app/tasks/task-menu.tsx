import type { Task, TaskStatus } from "@kushi/core/core/tasks/index.ts";
import { MoreIcon } from "../icons.tsx";
import { type ActionItem, ItemsMenuButton } from "../shell/menu-button.tsx";
import { MOVE_UNDER } from "./move-task.tsx";
import { LINK_FOLDER, UNLINK_FOLDER } from "./use-link-folder.tsx";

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
      ? { label: "改回未完成", run: () => run.onSetStatus("open") }
      : { label: "標成已取消", run: () => run.onSetStatus("cancelled") },
    { label: MOVE_UNDER, run: run.onMove },
    task.folder === null
      ? { label: LINK_FOLDER, run: run.onLink }
      : { label: UNLINK_FOLDER, run: run.onUnlink },
  ],
  [{ label: "刪除", danger: true, run: run.onDelete }],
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
    label="這個任務的選單"
    sheetLabel="這個任務的選單"
    sheetTitle={props.task.title}
    groups={taskActions(props.task, props)}
  >
    <MoreIcon />
  </ItemsMenuButton>
);
