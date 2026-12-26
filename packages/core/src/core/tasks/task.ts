import { LAST_MOMENT } from "../../lib/moment/index.ts";
import { panic } from "../../lib/result/index.ts";
import type { NotePath } from "../vault/note-path.ts";
import type { Day } from "./days.ts";
import { type Tag, tagsIn } from "./tags.ts";

export type TaskStatus = "open" | "done" | "cancelled";

/** What a task is now: what its changes, one after another, come to. */
export type TaskValues = {
  readonly title: string;
  /** What is written of it besides its title (說明), in Markdown, as it was typed; "" when nothing is. */
  readonly description: string;
  readonly status: TaskStatus;
  /** The day it is on; null while it is on none. */
  readonly day: Day | null;
  /**
   * The day it was done or cancelled on (完成日期), when one was given since
   * it last became so; null when none was, which leaves it the day of that
   * change (`finishedDay`), and for an open task.
   */
  readonly finishedOn: Day | null;
  /**
   * The ID of the task it is under (父任務), null for none. It may be a
   * deleted task's, or no task's in the file: it is kept, for when that is
   * back. In a file, never one that would close a cycle (`settleParents`).
   */
  readonly parent: string | null;
  /**
   * The folder it is linked to (連結目錄), whose main note is its
   * description; null for none. It may be of no folder in the vault, and
   * two devices may have linked one folder to two tasks (`linkedTasksIn`).
   */
  readonly folder: NotePath | null;
  /** A deleted task stays in the file, and is shown nowhere. */
  readonly deleted: boolean;
};

/** The values an edit gives a task. A day it was finished on is given, never taken away: another status does that. */
export type TaskEdit = Partial<Omit<TaskValues, "finishedOn">> & { readonly finishedOn?: Day };

/** Fields of the file this version does not know: kept as they are, and written back. */
export type UnknownFields = Readonly<Record<string, unknown>>;

/** One change made to a task, kept for good (任務歷程, GLOSSARY.md). */
export type TaskChange = {
  /** Random, one of its kind in the whole vault. */
  readonly id: string;
  /** When, in ISO 8601. */
  readonly at: string;
  readonly set: TaskEdit;
  /** The client that made it, by name, when an agent did, over MCP; not there for one made in the app. */
  readonly by?: string;
  /**
   * The ID of the change of this task whose description it moved to the main
   * note (主筆記): its own is blank, and says nothing of any other's, which
   * may have been made before it and not be known where it was (ADR 0023).
   */
  readonly movedDescription?: string;
  readonly unknown: UnknownFields;
  readonly unknownInSet: UnknownFields;
};

/**
 * A task in the task store. Its changes are what it is; the values beside
 * them are only worked out from them (`taskOf`), never set by themselves.
 */
export type Task = TaskValues & {
  /** Random, one of its kind in the whole vault. */
  readonly id: string;
  /** Its tags (標籤), read from its title (`tagsIn`); no change sets them. */
  readonly tags: readonly Tag[];
  /** In order (`compareChanges`); the first one made the task. */
  readonly changes: readonly TaskChange[];
  readonly unknown: UnknownFields;
};

/** What a tasks file holds, in the shape of the current version. */
export type TasksFile = {
  readonly tasks: readonly Task[];
  readonly unknown: UnknownFields;
};

/** A vault with no tasks yet, or no tasks file. */
export const emptyTasksFile: TasksFile = { tasks: [], unknown: {} };

/** When a change is made, the ID it gets, and the client that makes it when it is not the app: all come from outside. */
export type ChangeStamp = { readonly at: Date; readonly changeId: string; readonly by?: string };

/** The order changes apply in: by time, then by ID, so every device has the same one. */
export const compareChanges = (a: TaskChange, b: TaskChange): number =>
  Date.parse(a.at) - Date.parse(b.at) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** `description` as a task has it: one of nothing but space is none. */
export const cleanDescription = (description: string): string =>
  description.trim() === "" ? "" : description;

/** The last of `changes`, in order, that wrote a description, or cleared it; undefined when that very one was moved to the main note. */
const lastDescribing = (changes: readonly TaskChange[]): TaskChange | undefined => {
  const last = changes.findLast(
    ({ set, movedDescription }) => set.description !== undefined && movedDescription === undefined,
  );
  return changes.some(({ movedDescription }) => movedDescription === last?.id) ? undefined : last;
};

/** The change that wrote the description `task` has now; undefined while it has none. */
export const descriptionChangeOf = ({ description, changes }: Task): TaskChange | undefined =>
  description === "" ? undefined : lastDescribing(changes);

/** The day given for the status that the change at `index` of `changes`, in order, set: with it, or later while it was the status. */
export const finishedOnSince = (changes: readonly TaskChange[], index: number): Day | null => {
  const since = changes.slice(Math.max(index, 0));
  const next = since.findIndex(({ set }, at) => at > 0 && set.status !== undefined);
  const given = since
    .slice(0, next === -1 ? undefined : next)
    .findLast(({ set }) => set.finishedOn !== undefined);
  return given?.set.finishedOn ?? null;
};

/**
 * The task `changes` make, in any order; undefined when none of them gave it
 * a title, as only the changes of a task that was never added would. Its
 * parent is the last one set: the file it is put in settles it (`settleParents`).
 */
export const taskOf = (
  id: string,
  changes: readonly TaskChange[],
  unknown: UnknownFields,
): Task | undefined => {
  const inOrder = changes.toSorted(compareChanges);
  const none: TaskEdit = {};
  const edits = inOrder.reduce((last, { set }) => ({ ...last, ...set }), none);
  const {
    title,
    status = "open",
    day = null,
    parent = null,
    folder = null,
    deleted = false,
  } = edits;
  if (title === undefined) return undefined;
  return {
    id,
    title,
    tags: tagsIn(title),
    description: cleanDescription(lastDescribing(inOrder)?.set.description ?? ""),
    status,
    day,
    finishedOn:
      status === "open"
        ? null
        : finishedOnSince(
            inOrder,
            inOrder.findLastIndex(({ set }) => set.status !== undefined),
          ),
    parent,
    folder,
    deleted,
    changes: inOrder,
    unknown,
  };
};

/** The parent of each task, by its ID; null, or no entry, for none. */
type Parents = ReadonlyMap<string, string | null>;

export const parentsOf = (file: TasksFile): Parents =>
  new Map(file.tasks.map(({ id, parent }) => [id, parent]));

/** Whether the task `id` put under `parent` would be under itself, `parents` being what they are now. */
export const closesCycle = (parents: Parents, id: string, parent: string | null): boolean => {
  for (let above = parent; above !== null; above = parents.get(above) ?? null) {
    if (above === id) return true;
  }
  return false;
};

/**
 * `tasks`, each under the parent it has once every change of a parent, of
 * all of them, is made in one order (`compareChanges`), but one that would
 * close a cycle: that task stays under the parent it had then, and the change
 * stays in its history (ADR 0020). Each task may be moved without a cycle on
 * two devices, and the two moves together make one; with the same changes,
 * every device gives the same answer.
 */
export const settleParents = (tasks: readonly Task[]): readonly Task[] => {
  const moves = tasks.flatMap(({ id, changes }) =>
    changes.flatMap((change) => {
      const { parent } = change.set;
      return parent === undefined ? [] : [{ id, parent, change, at: Date.parse(change.at) }];
    }),
  );
  if (moves.length === 0) return tasks;
  // By the time first, read once for each: there may be thousands. By the task last, as two may share a change's ID.
  moves.sort((a, b) => a.at - b.at || compareChanges(a.change, b.change) || (a.id < b.id ? -1 : 1));
  const parents = new Map<string, string | null>();
  /** Those another was ever put under: only one of them can be above anything. */
  const above = new Set<string>();
  for (const { id, parent } of moves) {
    if ((parent === id || above.has(id)) && closesCycle(parents, id, parent)) continue;
    parents.set(id, parent);
    if (parent !== null) above.add(parent);
  }
  return tasks.map((task) => {
    const parent = parents.get(task.id) ?? null;
    return parent === task.parent ? task : { ...task, parent };
  });
};

/** `task` with `changes` too; one it has already is not added again. */
const withChanges = (task: Task, changes: readonly TaskChange[]): Task => {
  const known = new Set(task.changes.map(({ id }) => id));
  const added = changes.filter(({ id }) => !known.has(id));
  if (added.length === 0) return task;
  return (
    taskOf(task.id, [...task.changes, ...added], task.unknown) ??
    panic("a task lost its title when a change was added")
  );
};

/** `title` as a task keeps it, on one line with no space around it; undefined when it is blank. */
export const cleanTitle = (title: string): string | undefined =>
  title
    .split(/[\r\n\u2028\u2029]/)
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .join(" ") || undefined;

/** Who makes a change, for the change to hold: nothing when nobody is said. */
const madeBy = ({ by }: Pick<ChangeStamp, "by">): Pick<TaskChange, "by"> =>
  by === undefined ? {} : { by };

/**
 * The time and ID that make a change the last one, after `last` (see
 * `compareChanges`): made at `at`, or just after `last` when the clock is
 * behind, or, when no later time can be written, at the same one with an ID
 * that sorts after.
 */
const stampAfter = (last: TaskChange, { at, changeId }: ChangeStamp) => {
  const next = Date.parse(last.at) + 1;
  return next > LAST_MOMENT
    ? { id: `${last.id}${changeId}`, at: last.at }
    : {
        id: changeId,
        at: new Date(Math.max(Math.min(at.getTime(), LAST_MOMENT), next)).toISOString(),
      };
};

/** The last change that gave any task of `file` a parent. Before that, the parents would not be the ones a move is made among. */
const lastMove = (file: TasksFile): TaskChange | undefined => {
  const moves = file.tasks.flatMap(({ changes }) =>
    changes.filter((change) => change.set.parent !== undefined),
  );
  return moves.length === 0
    ? undefined
    : moves.reduce((latest, change) => (compareChanges(change, latest) > 0 ? change : latest));
};

/**
 * `file` with a new task at its end, open unless told otherwise. Under a
 * parent it is made later than any move known (`lastMove`), and so than its
 * siblings, even when the clock is behind.
 */
export const addTask = (
  file: TasksFile,
  {
    id,
    title,
    description = "",
    day,
    status = "open",
    parent = null,
  }: {
    readonly id: string;
    readonly title: string;
    readonly description?: string;
    readonly day: Day | null;
    readonly status?: TaskStatus;
    readonly parent?: string | null;
  },
  stamp: ChangeStamp,
): TasksFile => {
  const text = cleanDescription(description);
  const set: TaskEdit = {
    title,
    ...(text === "" ? {} : { description: text }),
    status,
    day,
    ...(parent === null ? {} : { parent }),
  };
  const last = parent === null ? undefined : lastMove(file);
  const created = {
    ...(last === undefined
      ? { id: stamp.changeId, at: stamp.at.toISOString() }
      : stampAfter(last, stamp)),
    set,
    ...madeBy(stamp),
    unknown: {},
    unknownInSet: {},
  };
  const task = taskOf(id, [created], {}) ?? panic("a new task has no title");
  return { ...file, tasks: settleParents([...file.tasks, task]) };
};

/** What of `edit` is different from what `task` of `file` is now; a parent it cannot be under is not. */
const differenceFrom = (
  file: TasksFile,
  task: Task,
  { title, description: typed, status, day, finishedOn, parent, folder, deleted }: TaskEdit,
): TaskEdit => {
  const description = typed === undefined ? undefined : cleanDescription(typed);
  const newStatus = status === undefined || status === task.status ? undefined : status;
  // With another status the day before is no more: the same one is given again.
  const known = newStatus === undefined ? task.finishedOn : null;
  return {
    ...(title === undefined || title === task.title ? {} : { title }),
    ...(description === undefined || description === task.description ? {} : { description }),
    ...(newStatus === undefined ? {} : { status: newStatus }),
    ...(day === undefined || day === task.day ? {} : { day }),
    ...(finishedOn === undefined || finishedOn === known || (newStatus ?? task.status) === "open"
      ? {}
      : { finishedOn }),
    ...(parent === undefined ||
    parent === task.parent ||
    closesCycle(parentsOf(file), task.id, parent)
      ? {}
      : { parent }),
    ...(folder === undefined || folder === task.folder ? {} : { folder }),
    ...(deleted === undefined || deleted === task.deleted ? {} : { deleted }),
  };
};

/** The change one of `task` that sets `set` comes after: its last, or a later move (`lastMove`), when it sets a parent. */
const lastBefore = (file: TasksFile, task: Task, set: TaskEdit): TaskChange => {
  const last = task.changes.at(-1) ?? panic("a task has no changes");
  const move = set.parent === undefined ? undefined : lastMove(file);
  return move !== undefined && compareChanges(move, last) > 0 ? move : last;
};

/**
 * `file` with the task `id` edited: the one way to change a title, a
 * description, a status, a day, the day it was finished on, a parent or a linked folder, to delete a task
 * and to bring it back. It adds one change with the values that are different, later than any
 * the task has, and with a parent than any other task's (`lastBefore`), even
 * when the clock is behind; with none different, `file` itself. A parent that
 * is the task itself or one below it is left out, and so is a day an open
 * task was finished on.
 *
 * `movedDescription` is the ID of the change (`descriptionChangeOf`) whose
 * description was put in the main note: when the task still has that one,
 * the change takes it away too.
 */
export const changeTask = (
  file: TasksFile,
  id: string,
  edit: TaskEdit,
  stamp: ChangeStamp,
  movedDescription?: string,
): TasksFile => {
  const task = file.tasks.find((one) => one.id === id);
  if (task === undefined) return file;
  const isMoved =
    movedDescription !== undefined && descriptionChangeOf(task)?.id === movedDescription;
  const set = differenceFrom(file, task, isMoved ? { ...edit, description: "" } : edit);
  if (Object.keys(set).length === 0) return file;
  const change = {
    ...stampAfter(lastBefore(file, task, set), stamp),
    set,
    ...madeBy(stamp),
    ...(isMoved ? { movedDescription } : {}),
    unknown: {},
    unknownInSet: {},
  };
  const changed = withChanges(task, [change]);
  const replaced = (by: Task) => file.tasks.map((one) => (one === task ? by : one));
  return {
    ...file,
    // Settling goes through every change of every task: only for a move. Any other leaves the parents settled as they are.
    tasks:
      set.parent === undefined
        ? replaced({ ...changed, parent: task.parent })
        : settleParents(replaced(changed)),
  };
};

/**
 * `file` with `tasks`, as this device has them, put into it: for when the
 * file was changed by something else while their changes were not written.
 * A task that is there gets the changes it lacks; one that is not is added.
 */
export const reapplyTasks = (file: TasksFile, tasks: readonly Task[]): TasksFile => {
  const here = new Map(tasks.map((task) => [task.id, task]));
  const there = new Set(file.tasks.map(({ id }) => id));
  return {
    ...file,
    tasks: settleParents([
      ...file.tasks.map((task) => withChanges(task, here.get(task.id)?.changes ?? [])),
      ...tasks.filter(({ id }) => !there.has(id)),
    ]),
  };
};
