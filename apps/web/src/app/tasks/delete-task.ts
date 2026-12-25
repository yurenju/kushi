import { flushSync } from "react-dom";
import {
  linkedTasksIn,
  subtasksIn,
  type Task,
  type TasksFile,
} from "@kushi/core/core/tasks/index.ts";
import type { Notices } from "../notice/notices.ts";
import { taskCheckId } from "./task-check.tsx";
import { boxesBeside, focusOnTasks } from "./task-focus.ts";
import type { TaskStore } from "./task-store.ts";

/** A task deleted together with those below it. */
export type Removal = {
  readonly task: Task;
  /** How many below it were deleted with it. */
  readonly below: number;
  /**
   * Brings back the ones this deleted, but one brought back or deleted by
   * something else since. One whose folder was linked to another task since comes back without it,
   * which is said. False when the tasks cannot be changed.
   */
  readonly undo: () => boolean;
  /** The change that deleted each task this did, by the task's ID. */
  readonly made: ReadonlyMap<string, string | undefined>;
  /**
   * `later` only took back what had brought some of these back: what it
   * deleted of them, `undo` brings back too.
   */
  readonly takeOver: (later: Removal) => void;
};

/** The task the folder of `task` was linked to after `then`, when it is linked to one. */
const linkedSince = ({ id, folder }: Task, then: TasksFile, now: TasksFile): Task | undefined => {
  if (folder === null) return undefined;
  const before = new Set(
    linkedTasksIn(then)
      .linkedTo(folder)
      .map((one) => one.id),
  );
  return linkedTasksIn(now)
    .linkedTo(folder)
    .find((one) => one.id !== id && !before.has(one.id));
};

/**
 * Deletes the task `id` and every one below it, together: the one way a task
 * is deleted. Undefined when it is not there, or the tasks cannot be changed.
 */
export const removeTask = (store: TaskStore, notices: Notices, id: string): Removal | undefined => {
  const { file } = store.getSnapshot();
  const task = file.tasks.find((one) => one.id === id && !one.deleted);
  if (task === undefined) return undefined;
  const ids = [task, ...subtasksIn(file).below(task)].map((one) => one.id);
  if (!store.changeAll(ids.map((one) => ({ id: one, edit: { deleted: true } })))) return undefined;

  /** The change that last deleted each task, or brought it back. */
  const lastDeletions = () =>
    new Map(
      store
        .getSnapshot()
        .file.tasks.map((one) => [
          one.id,
          one.changes.findLast(({ set }) => set.deleted !== undefined)?.id,
        ]),
    );
  const last = lastDeletions();
  const made = new Map(ids.map((one) => [one, last.get(one)]));
  return {
    task,
    below: ids.length - 1,
    made,
    takeOver: (later) => {
      for (const [one, change] of later.made) if (made.has(one)) made.set(one, change);
    },
    undo: () => {
      const now = lastDeletions();
      const { file: current } = store.getSnapshot();
      const back = current.tasks
        .filter((one) => made.has(one.id) && now.get(one.id) === made.get(one.id))
        .map((one) => ({ one, other: linkedSince(one, file, current) }));
      const isBack = store.changeAll(
        back.map(({ one, other }) => ({
          id: one.id,
          edit: { deleted: false, ...(other === undefined ? {} : { folder: null }) },
        })),
      );
      if (!isBack) return false;
      for (const { one, other } of back) {
        if (other === undefined) continue;
        const key = `task-back-unlinked-${one.id}`;
        notices.show({
          key,
          tone: "warn",
          text: `「${one.title}」復原了，但「${one.folder}」已經連結「${other.title}」，所以沒有連結目錄。`,
          actions: [{ label: "關閉", run: () => notices.dismiss(key) }],
        });
      }
      return true;
    },
  };
};

const noticeKey = (id: string) => `task-deleted-${id}`;

/**
 * Says that a task was deleted, and offers 復原, `onUndone` being called
 * after it. Each deletion has a notice of its own, which needs the page it
 * was made on no more: 復原 works from any page, and after other deletions.
 */
export const sayDeleted = (
  notices: Notices,
  { task: { id, title }, below, undo: bringBack }: Removal,
  onUndone: () => void,
): void => {
  sayWithUndo(notices, {
    key: noticeKey(id),
    text: below === 0 ? `已刪除「${title}」` : `已刪除「${title}」和底下 ${below} 個任務`,
    title,
    bringBack,
    onUndone,
  });
};

/**
 * Says `text`, what was done to the task `title`, and offers 復原:
 * `bringBack`, false when the tasks cannot be changed, which is said then,
 * and `onUndone` after it.
 */
export const sayWithUndo = (
  notices: Notices,
  {
    key,
    text,
    title,
    bringBack,
    onUndone,
  }: {
    readonly key: string;
    readonly text: string;
    readonly title: string;
    readonly bringBack: () => boolean;
    readonly onUndone: () => void;
  },
): void => {
  const undo = () => {
    const restored = flushSync(() => {
      if (!bringBack()) return false;
      notices.dismiss(key);
      return true;
    });
    if (restored) {
      onUndone();
      return;
    }
    notices.show({
      key,
      tone: "warn",
      text: `「${title}」沒有復原，任務現在不能修改。`,
      actions: [
        { label: "再試一次", run: undo },
        { label: "關閉", run: () => notices.dismiss(key) },
      ],
    });
  };
  notices.show({ key, tone: "info", text, actions: [{ label: "復原", run: undo }] });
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
  const next = boxesBeside(rowId);
  const removal = flushSync(() => removeTask(store, notices, id));
  if (removal === undefined) return;
  focusOnTasks(next);
  sayDeleted(notices, removal, () => {
    const box = document.getElementById(taskCheckId(rowId));
    focusOnTasks(box === null ? [] : [box]);
  });
};
