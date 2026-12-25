import type { Task, TasksFile } from "./task.ts";

/** How many of a task's subtasks are done, of those that count. */
export type Progress = { readonly done: number; readonly all: number };

/**
 * Which tasks of a file are under which (子任務, 父任務), as they are shown:
 * no deleted one, and one under a deleted task, or under one that is not in
 * the file, is under none.
 */
export type Subtasks = {
  /** Those right under `task`, whatever their status, in the order they were made. */
  readonly under: (task: Task) => readonly Task[];
  /** Those of every level below `task`, the nearest levels first. */
  readonly below: (task: Task) => readonly Task[];
  /** The task `task` is under, the one that is under, and so on, the topmost first. */
  readonly above: (task: Task) => readonly Task[];
  /** Of those right under `task`, but the cancelled ones; undefined when there are none. */
  readonly progressOf: (task: Task) => Progress | undefined;
};

/** Between the titles of the tasks above one, as they are shown in one line. */
export const ABOVE_SEPARATOR = " › ";

/** When a task was made: its first change. */
export const madeAt = (task: Task): number => Date.parse(task.changes[0]?.at ?? "");

export const subtasksIn = (file: TasksFile): Subtasks => {
  const shown = new Map(
    file.tasks.filter(({ deleted }) => !deleted).map((task) => [task.id, task]),
  );
  const byParent = Map.groupBy(
    [...shown.values()].filter(({ parent }) => parent !== null),
    ({ parent }) => parent,
  );
  const under = ({ id }: Task) =>
    (byParent.get(id) ?? []).toSorted((a, b) => madeAt(a) - madeAt(b));
  return {
    under,
    below: (task) => {
      const below = [...under(task)];
      // It grows as it is gone through; a file has no cycle (`settleParents`).
      for (const one of below) below.push(...under(one));
      return below;
    },
    above: (task) => {
      const above: Task[] = [];
      // A file has no cycle (`settleParents`).
      for (let at: Task | undefined = task; at !== undefined;) {
        at = at.parent === null ? undefined : shown.get(at.parent);
        if (at !== undefined) above.unshift(at);
      }
      return above;
    },
    progressOf: (task) => {
      const counted = under(task).filter(({ status }) => status !== "cancelled");
      const done = counted.filter(({ status }) => status === "done").length;
      return counted.length === 0 ? undefined : { done, all: counted.length };
    },
  };
};

/**
 * Those below the task `id` that are still to do, on any level: what is
 * asked about before it is done or cancelled. None for a deleted task.
 */
export const openBelow = (file: TasksFile, id: string): readonly Task[] => {
  const task = file.tasks.find((one) => one.id === id && !one.deleted);
  return task === undefined
    ? []
    : subtasksIn(file)
        .below(task)
        .filter(({ status }) => status === "open");
};
