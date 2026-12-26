import { type Day, momentOfDay } from "./days.ts";
import { inGroups, statusSince } from "./grouping.ts";
import { hasTag, type Tag } from "./tags.ts";
import type { Task, TasksFile, TaskStatus } from "./task.ts";

/** A moment, and where it was said: what day it is there then. */
export type LocalMoment = {
  readonly at: Date;
  /** How far the clock there is ahead of UTC, in milliseconds. */
  readonly offset: number;
};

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
  /**
   * Done or cancelled at this moment or later. One given the day it was
   * finished on (完成日期) was at any time of that day, where the moment is.
   */
  readonly finishedFrom?: LocalMoment | undefined;
  /** Done or cancelled before this moment, that day the same way. */
  readonly finishedBefore?: LocalMoment | undefined;
};

const isOnDayOf = ({ day }: Task, { dayFrom, dayTo, undated }: TaskQuery): boolean => {
  if (undated === true && day !== null) return false;
  if (dayFrom !== undefined && (day === null || day < dayFrom)) return false;
  return dayTo === undefined || (day !== null && day <= dayTo);
};

const MS_A_DAY = 86_400_000;

const isFinishedIn = (task: Task, { finishedFrom, finishedBefore }: TaskQuery): boolean => {
  if (finishedFrom === undefined && finishedBefore === undefined) return true;
  if (task.status === "open") return false;
  const { finishedOn } = task;
  if (finishedOn === null) {
    const finished = statusSince(task);
    return (
      (finishedFrom === undefined || finished >= finishedFrom.at) &&
      (finishedBefore === undefined || finished < finishedBefore.at)
    );
  }
  if (finishedFrom !== undefined && finishedBefore !== undefined) {
    // Else a day with both in it would be in a range with nothing in it.
    if (finishedFrom.at >= finishedBefore.at) return false;
  }
  const beginsAt = ({ offset }: LocalMoment) => momentOfDay(finishedOn).getTime() - offset;
  return (
    (finishedFrom === undefined || beginsAt(finishedFrom) + MS_A_DAY > finishedFrom.at.getTime()) &&
    (finishedBefore === undefined || beginsAt(finishedBefore) < finishedBefore.at.getTime())
  );
};

/** What day a moment is where the clock is `offset` ahead of UTC. */
const dayWith =
  ({ offset }: LocalMoment) =>
  (moment: Date): Day =>
    new Date(moment.getTime() + offset).toISOString().slice(0, 10);

/** 今天 and 之後 are both by day, so one after the other they are, whichever day parts them. */
const ANY_DAY: Day = "2000-01-01";

/**
 * The tasks of `file` that `query` asks for, in the order of the task page
 * (任務頁); no deleted ones, but every subtask, also one the page does not list.
 * The finished ones are by their days where the range is, if there is one.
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
  const where = query.finishedFrom ?? query.finishedBefore;
  const { today, later, undated, finished } = inGroups(
    matching,
    ANY_DAY,
    undefined,
    where && dayWith(where),
  );
  return [...today, ...later, ...undated, ...finished];
};
