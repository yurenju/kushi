import { linkedTasksIn, subtasksIn, type Task, type TasksFile } from "../../core/tasks/index.ts";
import type { TaskNews } from "./task-news.ts";
import type { SavedTasks } from "./saved-tasks.ts";

/** A task deleted together with those below it. */
export type Removal = {
  readonly task: Task;
  /** How many below it were deleted with it. */
  readonly below: number;
  /**
   * Brings back the ones this deleted, but one brought back or deleted by
   * something else since. One whose folder was linked to another task since comes back without it,
   * which is told. False when the tasks cannot be changed.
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
export const removeTask = (
  store: SavedTasks,
  tell: (news: TaskNews) => void,
  id: string,
): Removal | undefined => {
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
        if (other !== undefined) tell({ _tag: "BackWithoutFolder", task: one, other });
      }
      return true;
    },
  };
};
