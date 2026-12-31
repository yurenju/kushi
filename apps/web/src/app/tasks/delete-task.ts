import { flushSync } from "react-dom";
import { type Task, taskName } from "@kushi/core/core/tasks/index.ts";
import { type Removal, removeTask } from "@kushi/core/workflows/tasks/remove-task.ts";
import type { Notices } from "../notice/notices.ts";
import { sayWithUndo } from "./say-with-undo.ts";
import { besideRow, focusOnTasks, taskCheckId } from "./task-focus.ts";
import { taskNoticesIn } from "./task-notices.ts";
import type { TaskStore } from "./task-store.ts";
import { t } from "../../lib/i18n/index.ts";
import { tasksMessages } from "./tasks.messages.ts";

const noticeKey = (id: string) => `task-deleted-${id}`;

/**
 * Says that a task was deleted, and offers 復原, `onUndone` being called
 * after it. Each deletion has a notice of its own, which needs the page it
 * was made on no more: 復原 works from any page, and after other deletions.
 */
export const sayDeleted = (
  notices: Notices,
  { task, below, undo: bringBack }: Removal,
  onUndone: () => void,
): void => {
  const title = taskName(task);
  sayWithUndo(notices, {
    key: noticeKey(task.id),
    text:
      below === 0
        ? t(tasksMessages.deleted, { title })
        : t(tasksMessages.deletedWithBelow, { title, count: below }),
    title,
    bringBack,
    onUndone,
  });
};

/** Takes away what `sayDeleted` says of the task `id`: it was brought back in another way. */
export const dismissDeleted = (notices: Notices, id: string): void =>
  notices.dismiss(noticeKey(id));

/** Deletes a task where it is listed, asking nothing (`sayDeleted`). `rowId` is the row it is deleted from (`rowIdOf`). */
export const deleteTask = (
  store: TaskStore,
  notices: Notices,
  { id }: Task,
  rowId: string,
): void => {
  // The row goes, and the focus in it.
  const next = besideRow(rowId);
  const removal = flushSync(() => removeTask(store, taskNoticesIn(notices), id));
  if (removal === undefined) return;
  focusOnTasks(next);
  sayDeleted(notices, removal, () => {
    const box = document.getElementById(taskCheckId(rowId));
    focusOnTasks(box === null ? [] : [box]);
  });
};
