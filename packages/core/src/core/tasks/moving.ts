import { createNameSearch, type NameSearch } from "../links/index.ts";
import { ABOVE_SEPARATOR, madeAt, subtasksIn } from "./subtasks.ts";
import { rangesInName, taskName } from "./tags.ts";
import { closesCycle, parentsOf, type TasksFile } from "./task.ts";

/** What a task can be put under (移到…底下). */
export type ParentChoice = {
  /** The task's ID; null for under none. */
  readonly parent: string | null;
  /** What it is called: its title without its tags (`taskName`). */
  readonly title: string;
  /** The names of the tasks above it, the topmost first, in one line; "" when there are none. */
  readonly above: string;
  /** Whether the task to be moved is there now. */
  readonly current: boolean;
};

/**
 * Finds what the task `id` of `file` can be put under, by title, its tags
 * too, and by the names above: under none, first while nothing is typed, or any task still
 * to do, the newest first. Not itself nor one below it, also one that is so
 * only by way of a deleted task and is shown elsewhere: `changeTask` would
 * not make that move. `underNone` is what under none is called, and found by.
 * At most `limit` are given.
 */
export const parentSearch = (
  file: TasksFile,
  id: string,
  underNone: string,
  limit?: number,
): NameSearch<ParentChoice> => {
  const parents = parentsOf(file);
  const { above } = subtasksIn(file);
  const now = parents.get(id) ?? null;
  const titles = new Map(file.tasks.map(({ id: one, title }) => [one, title]));
  const titleOf = ({ parent, title }: ParentChoice) =>
    parent === null ? title : (titles.get(parent) ?? title);
  const choices = file.tasks
    .filter((task) => !task.deleted && task.status === "open" && !closesCycle(parents, id, task.id))
    // Turned round first, as in 沒排日期: of two made at one moment, the later one in the file is the newer.
    .toReversed()
    .toSorted((a, b) => madeAt(b) - madeAt(a))
    .map((task) => ({
      parent: task.id,
      title: taskName(task),
      above: above(task).map(taskName).join(ABOVE_SEPARATOR),
      current: task.id === now,
    }));
  const names = createNameSearch<ParentChoice>(
    [{ parent: null, title: underNone, above: "", current: now === null }, ...choices],
    titleOf,
    { placeOf: (choice) => choice.above, ...(limit === undefined ? {} : { limit }) },
  );
  return {
    search: (query) => {
      const { found, total } = names.search(query);
      return {
        total,
        found: found.map((one) => ({
          ...one,
          matches: rangesInName(titleOf(one.item), one.matches),
        })),
      };
    },
  };
};
