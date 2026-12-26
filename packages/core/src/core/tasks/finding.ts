import type { Day } from "./days.ts";
import { inGroups, statusSince } from "./grouping.ts";
import { hasTag, type Tag } from "./tags.ts";
import type { Task, TasksFile, TaskStatus } from "./task.ts";

/** Which tasks to find: those that are as every part given says. */
export type TaskQuery = {
  readonly status: readonly TaskStatus[];
  /** Right under the task with this ID (子任務). */
  readonly parent?: string | undefined;
  /** With this tag (標籤) in its title. */
  readonly tag?: Tag | undefined;
  /** On this day or a later one. */
  readonly dayFrom?: Day | undefined;
  /** On this day or an earlier one. */
  readonly dayTo?: Day | undefined;
  /** On no day. */
  readonly undated?: boolean | undefined;
  /** Done or cancelled at this moment or later. */
  readonly finishedFrom?: Date | undefined;
  /** Done or cancelled before this moment. */
  readonly finishedBefore?: Date | undefined;
};

const isOnDayOf = ({ day }: Task, { dayFrom, dayTo, undated }: TaskQuery): boolean => {
  if (undated === true && day !== null) return false;
  if (dayFrom !== undefined && (day === null || day < dayFrom)) return false;
  return dayTo === undefined || (day !== null && day <= dayTo);
};

const isFinishedIn = (task: Task, { finishedFrom, finishedBefore }: TaskQuery): boolean => {
  if (finishedFrom === undefined && finishedBefore === undefined) return true;
  if (task.status === "open") return false;
  const finished = statusSince(task);
  return (
    (finishedFrom === undefined || finished >= finishedFrom) &&
    (finishedBefore === undefined || finished < finishedBefore)
  );
};

/** 今天 and 之後 are both by day, so one after the other they are, whichever day parts them. */
const ANY_DAY: Day = "2000-01-01";

/**
 * The tasks of `file` that `query` asks for, in the order of the task page
 * (任務頁); no deleted ones, but every subtask, also one the page does not list.
 */
export const findTasks = (file: TasksFile, query: TaskQuery): readonly Task[] => {
  const matching = file.tasks.filter(
    (task) =>
      query.status.includes(task.status) &&
      (query.parent === undefined || task.parent === query.parent) &&
      (query.tag === undefined || hasTag(task, query.tag)) &&
      isOnDayOf(task, query) &&
      isFinishedIn(task, query),
  );
  const { today, later, undated, finished } = inGroups(matching, ANY_DAY);
  return [...today, ...later, ...undated, ...finished];
};
