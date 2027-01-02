/**
 * Looking at what is under the tasks found, and over them, without leaving
 * the list (DailyTasks in docs/design-system.md): unfolded in place on a
 * computer, one level after another in the phone layout. Nothing here draws:
 * each step gives what is looked at next, and how it goes there.
 */
import type { Task } from "./task.ts";
import type { TasksForDay } from "./tasks-for-day.ts";

/** The tasks to look at, and those found by what is typed. */
export type Look = { readonly all: TasksForDay; readonly found: readonly Task[] };

/** The ID of the task chosen, null for adding what is typed. */
type Chosen = { readonly chosen: string | null };

/** What is found, with what is under some of it in place. */
export type Unfolded = Chosen & {
  readonly _tag: "Unfolded";
  /** The IDs of those with what is under them shown. */
  readonly open: ReadonlySet<string>;
  /** In the place of some found, by ID: the ID of the one above it that is shown over it. */
  readonly lifted: ReadonlyMap<string, string>;
};

/** A list that was looked at: what is found, or the task `of` and what is under it. */
type Level = Chosen & { readonly of: string | null };

/** One list at a time, and those seen before it, the last one last. */
export type Levels = Level & {
  readonly _tag: "Levels";
  /** Each with how far it was scrolled. */
  readonly before: readonly (Level & { readonly scrolled: number })[];
};

export type LookingAround = Unfolded | Levels;

/** What was typed, looked at anew. */
export const unfolded: LookingAround = {
  _tag: "Unfolded",
  open: new Set(),
  lifted: new Map(),
  chosen: null,
};
export const levels: LookingAround = { _tag: "Levels", of: null, before: [], chosen: null };

/** Where a step goes, and how: another one chosen, into more, or out of it; nowhere when undefined. */
export type Going = {
  readonly to: LookingAround;
  readonly by: "stay" | "open" | "close" | undefined;
};

/** A task listed. */
export type LookedAt = {
  readonly task: Task;
  /** How many of those listed it is under. */
  readonly depth: number;
  /** How many under it are still to do. */
  readonly below: number;
  /** Whether those are listed under it. */
  readonly isOpen: boolean;
  /** Whether there is a way to what is under it: in the phone layout not from the one over its level. */
  readonly goesIn: boolean;
  /** The names above it, when it is not listed under them; "" for none. */
  readonly above: string;
  /** Whether the one above it can be shown over it: not a finished one, which cannot be put on a day. */
  readonly canGoUp: boolean;
};

/** The one above `task`, when it is still to do. */
const openParent = ({ all }: Look, { parent }: Task): Task | undefined =>
  parent === null ? undefined : all.get(parent);

/** What is in the place of `task`, one of those found. */
const rootOf = ({ all }: Look, { lifted }: Unfolded, task: Task): Task => {
  const over = lifted.get(task.id);
  const way = all.above(task);
  const from = way.findIndex(({ id }) => id === over);
  const isOpen = from !== -1 && way.slice(from).every(({ id }) => all.get(id) !== undefined);
  return (isOpen ? way[from] : undefined) ?? task;
};

const rowOf = (look: Look, task: Task, depth: number): LookedAt => {
  const below = look.all.under(task).length;
  return {
    task,
    depth,
    below,
    isOpen: false,
    goesIn: below > 0,
    above: depth > 0 ? "" : look.all.shown(task, "").above,
    canGoUp: depth === 0 && openParent(look, task) !== undefined,
  };
};

const rowsUnfolded = (look: Look, at: Unfolded): readonly LookedAt[] => {
  const roots = look.found.map((task) => rootOf(look, at, task));
  /** Whether it is listed under another root. */
  const isUnderRoot = (task: Task) => {
    const way = look.all.above(task);
    return way.some(
      (over, index) =>
        roots.some(({ id }) => id === over.id) &&
        way.slice(index).every(({ id }) => at.open.has(id)),
    );
  };
  const withUnder = (task: Task, depth: number): readonly LookedAt[] => {
    const row = rowOf(look, task, depth);
    return row.below > 0 && at.open.has(task.id)
      ? [
          { ...row, isOpen: true },
          ...look.all.under(task).flatMap((one) => withUnder(one, depth + 1)),
        ]
      : [row];
  };
  return [...new Set(roots)]
    .filter((root) => !isUnderRoot(root))
    .flatMap((root) => withUnder(root, 0));
};

/** The tasks listed, in order; what is typed, to be added, is before them while `showsAdding`. */
export const rowsIn = (look: Look, at: LookingAround): readonly LookedAt[] => {
  if (at._tag === "Unfolded") return rowsUnfolded(look, at);
  const over = at.of === null ? undefined : look.all.get(at.of);
  return over === undefined
    ? look.found.map((task) => rowOf(look, task, 0))
    : [
        { ...rowOf(look, over, 0), goesIn: false },
        ...look.all.under(over).map((task) => rowOf(look, task, 1)),
      ];
};

/** Whether adding what is typed is among the choices: not on a level of its own. */
export const showsAdding = (at: LookingAround): boolean => at._tag === "Unfolded" || at.of === null;

export const choose = (at: LookingAround, chosen: string | null): LookingAround => ({
  ...at,
  chosen,
});

/** `at` as far as it can still be shown: tasks may have been finished, or moved, since. */
export const settled = (look: Look, at: LookingAround): LookingAround => {
  if (at._tag === "Levels" && at.of !== null && look.all.get(at.of) === undefined) {
    return settled(look, lastLevel(at));
  }
  const rows = rowsIn(look, at);
  if (rows.some(({ task }) => task.id === at.chosen)) return at;
  const first = showsAdding(at) ? null : (rows[0]?.task.id ?? null);
  return at.chosen === first ? at : choose(at, first);
};

const nowhere = (at: LookingAround): Going => ({ to: at, by: undefined });

/** The next one chosen, or the one before; the ends are the ends. */
export const step = (look: Look, at: LookingAround, by: 1 | -1): Going => {
  const ids = [...(showsAdding(at) ? [null] : []), ...rowsIn(look, at).map(({ task }) => task.id)];
  const next = ids[ids.indexOf(at.chosen) + by];
  return next === undefined ? nowhere(at) : { to: choose(at, next), by: "stay" };
};

const lastLevel = (at: Levels): Levels => {
  const last = at.before.at(-1);
  return last === undefined
    ? { ...at, of: null }
    : { _tag: "Levels", of: last.of, chosen: last.chosen, before: at.before.slice(0, -1) };
};

/** Another level; back from it, what is chosen now is again. */
const toLevel = (at: Levels, of: string, chosen: string, scrolled: number): Going => ({
  to: {
    _tag: "Levels",
    of,
    chosen,
    before: [...at.before, { of: at.of, chosen: at.chosen, scrolled }],
  },
  by: "open",
});

/** The first found whose place `root` has. */
const sourceOf = (look: Look, at: Unfolded, root: string): Task | undefined =>
  look.found.find((task) => rootOf(look, at, task).id === root);

const fold = (look: Look, at: Unfolded, task: Task): Going => {
  const risen = look.found.filter(({ id }) => at.lifted.get(id) === task.id);
  const open = new Set(at.open);
  open.delete(task.id);
  // What was opened on the way up to it goes with it, not what it is in itself.
  for (const one of risen) {
    const way = look.all.above(one).map(({ id }) => id);
    for (const id of way.slice(way.indexOf(task.id))) open.delete(id);
  }
  const ids = new Set(risen.map(({ id }) => id));
  const lifted = new Map([...at.lifted].filter(([id]) => !ids.has(id)));
  return { to: { ...at, open, lifted, chosen: risen[0]?.id ?? task.id }, by: "close" };
};

/** Shows what is under the task `id`, or puts it away; in the phone layout goes to it, from a list that is `scrolled`. */
export const openOrClose = (look: Look, at: LookingAround, id: string, scrolled = 0): Going => {
  const row = rowsIn(look, at).find(({ task }) => task.id === id);
  if (row === undefined || !row.goesIn) return nowhere(at);
  if (at._tag === "Levels") {
    return toLevel(at, id, look.all.under(row.task)[0]?.id ?? id, scrolled);
  }
  return row.isOpen
    ? fold(look, at, row.task)
    : { to: { ...at, open: new Set([...at.open, id]), chosen: id }, by: "open" };
};

/** Shows the one above the task `id`, and what else is under that, `id` staying chosen; in the phone layout that is a level. */
export const up = (look: Look, at: LookingAround, id: string, scrolled = 0): Going => {
  const row = rowsIn(look, at).find(({ task }) => task.id === id);
  const over = row?.canGoUp === true ? openParent(look, row.task) : undefined;
  if (over === undefined) return nowhere(at);
  if (at._tag === "Levels") return toLevel(at, over.id, id, scrolled);
  const source = sourceOf(look, at, id);
  if (source === undefined) return nowhere(at);
  return {
    to: {
      ...at,
      open: new Set([...at.open, over.id]),
      lifted: new Map([...at.lifted, [source.id, over.id]]),
      chosen: id,
    },
    by: "open",
  };
};

/** Out of it: to the list seen before in the phone layout, and to what was found, all at once, on a computer. */
export const back = (look: Look, at: LookingAround): Going => {
  if (at._tag === "Levels") {
    return at.of === null ? nowhere(at) : { to: lastLevel(at), by: "close" };
  }
  const isAsFound = rowsIn(look, at).every(({ depth, isOpen }) => depth === 0 && !isOpen);
  if (isAsFound && at.lifted.size === 0) return nowhere(at);
  const task = at.chosen === null ? undefined : look.all.get(at.chosen);
  const way = task === undefined ? [] : [task, ...look.all.above(task).toReversed()];
  const isFound = ({ id }: Task) => look.found.some((one) => one.id === id);
  const root = way.find(({ id }) => sourceOf(look, at, id) !== undefined);
  const chosen = way.find(isFound) ?? (root && sourceOf(look, at, root.id));
  return { to: choose(unfolded, chosen?.id ?? null), by: "close" };
};

/** →: shows what is under the chosen one, or goes to the first of it. */
export const goRight = (look: Look, at: LookingAround, scrolled = 0): Going => {
  const row = rowsIn(look, at).find(({ task }) => task.id === at.chosen);
  if (row === undefined) return nowhere(at);
  return row.isOpen ? step(look, at, 1) : openOrClose(look, at, row.task.id, scrolled);
};

/** ←: puts away what is under the chosen one, goes to the one it is under, or shows the one above it; in the phone layout, back. */
export const goLeft = (look: Look, at: LookingAround, scrolled = 0): Going => {
  if (at._tag === "Levels" && at.of !== null) return back(look, at);
  const rows = rowsIn(look, at);
  const index = rows.findIndex(({ task }) => task.id === at.chosen);
  const row = rows[index];
  if (row === undefined) return nowhere(at);
  if (row.isOpen) return openOrClose(look, at, row.task.id);
  const over = rows.slice(0, index).findLast(({ depth }) => depth < row.depth);
  return over === undefined
    ? up(look, at, row.task.id, scrolled)
    : { to: choose(at, over.task.id), by: "stay" };
};
