import { createNameSearch, type MatchRange, matchRangesOf, searchTermsOf } from "../links/index.ts";
import type { Day } from "./days.ts";
import { tasksOn } from "./grouping.ts";
import { madeAt, subtasksIn } from "./subtasks.ts";
import { rangesInName, taskName } from "./tags.ts";
import type { Task, TasksFile } from "./task.ts";

/** How many are found at most: below what is typed, above a phone's keyboard. */
const MOST_FOUND = 5;

/** Between the names above a task in the list of those found: 「›」 there goes to the tasks under one. */
const ABOVE_FOUND = " / ";

/** The name of a task and of those above it, and where what was typed is in them. */
export type ShownTask = {
  readonly name: string;
  readonly matches: readonly MatchRange[];
  /** The names above it in one line, the topmost first; "" when it is under none. */
  readonly above: string;
  readonly aboveMatches: readonly MatchRange[];
};

/** The tasks of a file, for putting one of them on a day by what is typed as a new one. */
export type TasksForDay = {
  /**
   * Those still to do with each word typed in the title or in the name of
   * one above, and one at least in the title: those on no day first, then
   * those on another, then those on the day's list. None while nothing is typed.
   */
  readonly search: (query: string) => readonly Task[];
  readonly shown: (task: Task, query: string) => ShownTask;
  /** Whether it is on the list of the day already (`tasksOn`), an overdue one on today's too. */
  readonly isListed: (task: Task) => boolean;
  /** The task with this ID, if it is still to do. */
  readonly get: (id: string) => Task | undefined;
  /** Those right under it still to do. */
  readonly under: (task: Task) => readonly Task[];
  /** Those above it, the topmost first, whatever their status. */
  readonly above: (task: Task) => readonly Task[];
};

export const tasksForDay = (file: TasksFile, day: Day, today: Day): TasksForDay => {
  const { above, under } = subtasksIn(file);
  const open = file.tasks.filter((task) => !task.deleted && task.status === "open");
  const byId = new Map(open.map((task) => [task.id, task]));
  const listed = new Set(tasksOn(file, day, today).map(({ id }) => id));
  const isListed = ({ id }: Task) => listed.has(id);
  const aboveText = (task: Task) => above(task).map(taskName).join(ABOVE_FOUND);
  const names = createNameSearch(
    // The newest first, as in 沒排日期, of those that match as well.
    open.toReversed().toSorted((a, b) => madeAt(b) - madeAt(a)),
    ({ title }) => title,
    {
      limit: MOST_FOUND,
      placeOf: aboveText,
      inName: true,
      rankOf: (task) => (isListed(task) ? 2 : task.day === null ? 0 : 1),
    },
  );
  return {
    search: (query) =>
      searchTermsOf(query).length === 0 ? [] : names.search(query).found.map(({ item }) => item),
    shown: (task, query) => {
      const terms = searchTermsOf(query);
      const inLine = aboveText(task);
      return {
        name: taskName(task),
        matches: rangesInName(task.title, matchRangesOf(task.title, terms)),
        above: inLine,
        aboveMatches: matchRangesOf(inLine, terms),
      };
    },
    isListed,
    get: (id) => byId.get(id),
    under: (task) => under(task).filter(({ status }) => status === "open"),
    above,
  };
};
