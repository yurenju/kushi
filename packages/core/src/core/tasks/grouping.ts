import { type Day, localDay } from "./days.ts";
import { madeAt, type Subtasks, subtasksIn } from "./subtasks.ts";
import { hasTag, type Tag } from "./tags.ts";
import { finishedOnSince, type Task, type TasksFile } from "./task.ts";

/** The groups of the task page (任務頁), each in the order it is shown in. */
export type TaskGroups = {
  /** 今天: today and before, by day, so the overdue ones come first. */
  readonly today: readonly Task[];
  /** 之後: by day. */
  readonly later: readonly Task[];
  /** 沒排日期: the newest first; no subtask, but one it could not be found without (`groupTasks`). */
  readonly undated: readonly Task[];
  /** 已完成: done and cancelled ones, the last finished first. */
  readonly finished: readonly Task[];
};

/** When a task last became what it is now, open, done or cancelled. */
export const statusSince = (task: Task): Date =>
  new Date(
    (task.changes.findLast(({ set }) => set.status === task.status) ?? task.changes[0])?.at ?? "",
  );

/**
 * The day a task was done or cancelled on (完成日期): the one given for it, or
 * the day its status changed, as `dayAt` has it, where this device is when left out.
 */
export const finishedDay = (task: Task, dayAt: (moment: Date) => Day = localDay): Day =>
  task.finishedOn ?? dayAt(statusSince(task));

/** The group an open task is in, by its day alone. */
const dayGroupOf = ({ day }: Pick<Task, "day">, today: Day): "today" | "later" | "undated" =>
  day === null ? "undated" : day <= today ? "today" : "later";

/** By day, and those of one day in the order they were made. */
const compareByDay = (a: Task, b: Task): number => {
  const [day, other] = [a.day ?? "", b.day ?? ""];
  return day < other ? -1 : day > other ? 1 : madeAt(a) - madeAt(b);
};

const compareNewestFirst = (a: Task, b: Task): number => madeAt(b) - madeAt(a);

/** By the day they were finished on, the last one first, and those of one day by when their status changed. */
const lastFinishedFirst = (
  tasks: readonly Task[],
  dayAt?: (moment: Date) => Day,
): readonly Task[] =>
  tasks
    .map((task) => ({
      task,
      day: finishedDay(task, dayAt),
      since: statusSince(task).getTime(),
    }))
    .toSorted((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : b.since - a.since))
    .map(({ task }) => task);

/** `tasks` in their groups, every one that is not deleted (`groupTasks`); `dayAt` as in `finishedDay`. */
export const inGroups = (
  tasks: readonly Task[],
  today: Day,
  inPlace: ReadonlySet<string> = new Set(),
  dayAt?: (moment: Date) => Day,
): TaskGroups => {
  const kept = tasks.filter(({ deleted }) => !deleted);
  const isFinished = ({ id, status }: Task) => status !== "open" && !inPlace.has(id);
  const byDay = Object.groupBy(
    kept.filter((task) => !isFinished(task)),
    (task) => dayGroupOf(task, today),
  );
  return {
    today: (byDay.today ?? []).toSorted(compareByDay),
    later: (byDay.later ?? []).toSorted(compareByDay),
    // Turned round first: of two made at one moment, the later one in the file is the newer.
    undated: (byDay.undated ?? []).toReversed().toSorted(compareNewestFirst),
    finished: lastFinishedFirst(kept.filter(isFinished), dayAt),
  };
};

/**
 * The tasks of `file` in their groups, `today` being the local day; deleted
 * ones are in none. A finished task whose ID is in `inPlace` is not among
 * the finished yet, but where it would be were it open. A subtask (子任務) on
 * no day is in none either (the last argument is `subtasksIn` the file, for who has it): it is to be seen under its parent, unless one of
 * those above it is finished.
 */
export const groupTasks = (
  file: TasksFile,
  today: Day,
  inPlace: ReadonlySet<string> = new Set(),
  { above }: Pick<Subtasks, "above"> = subtasksIn(file),
): TaskGroups => {
  const groups = inGroups(file.tasks, today, inPlace);
  const isListed = (task: Task) => {
    const over = above(task);
    return (
      over.length === 0 || over.some(({ id, status }) => status !== "open" && !inPlace.has(id))
    );
  };
  return { ...groups, undated: groups.undated.filter(isListed) };
};

/** The number beside a group: how many of its tasks are still to do. */
export const openCount = (tasks: readonly Task[]): number =>
  tasks.filter(({ status }) => status === "open").length;

/** Whether a cancelled task had been done, on `day`, until then. */
const wasDoneOn = (task: Task, day: Day): boolean => {
  const index = task.changes.findLastIndex(
    ({ set }) => set.status !== undefined && set.status !== "cancelled",
  );
  const before = task.changes[index];
  if (before?.set.status !== "done") return false;
  return (finishedOnSince(task.changes, index) ?? localDay(new Date(before.at))) === day;
};

/**
 * The tasks of `file` with `tag` in their groups, as `groupTasks` has them;
 * a subtask on no day too, which nothing else would tell of.
 */
export const groupTagged = (
  file: TasksFile,
  tag: Tag,
  today: Day,
  inPlace: ReadonlySet<string> = new Set(),
): TaskGroups =>
  inGroups(
    file.tasks.filter((task) => hasTag(task, tag)),
    today,
    inPlace,
  );

/**
 * The tasks of `day` in 一週, whatever their status, in the order they were
 * made: those planned for it, the overdue ones too, and those planned for no
 * day that were done on it. So each is on one day at most.
 */
export const tasksInWeek = (file: TasksFile, day: Day): readonly Task[] =>
  file.tasks
    .filter(
      (task) =>
        !task.deleted &&
        (task.day === day ||
          (task.day === null && task.status === "done" && finishedDay(task) === day)),
    )
    .toSorted((a, b) => madeAt(a) - madeAt(b));

/**
 * The tasks of `day` for its daily note (每日筆記), whatever their status:
 * those planned for it, and those done on it wherever they were planned, one
 * cancelled since staying where it was unless it was given the day it was
 * cancelled on. On `today`, the open ones of the days before too, and one of those cancelled
 * today, which stays where it was. By day, as in 今天, so the overdue ones
 * come first; one planned for no day is among those of `day`.
 */
export const tasksOn = (file: TasksFile, day: Day, today: Day): readonly Task[] => {
  const endedThen = (task: Task) => finishedDay(task) === day;
  const isOn = (task: Task): boolean => {
    if (task.day === day || (task.status === "done" && endedThen(task))) return true;
    if (task.status === "cancelled" && task.finishedOn === null && wasDoneOn(task, day)) {
      return true;
    }
    const overdue = day === today && task.day !== null && task.day < day;
    return overdue && (task.status === "open" || (task.status === "cancelled" && endedThen(task)));
  };
  const placed = (task: Task) => ({ ...task, day: task.day ?? day });
  return file.tasks
    .filter((task) => !task.deleted && isOn(task))
    .toSorted((a, b) => compareByDay(placed(a), placed(b)));
};
