import { type Moved, pathAfter } from "../vault/moving.ts";
import { nfc } from "../vault/note-path.ts";
import { linksIn } from "./linked-folder.ts";
import { changeTask, type ChangeStamp, type TaskEdit, type TasksFile } from "./task.ts";

/**
 * `file` with its tasks following a move, each one changed by it as one
 * change; `file` itself when none is. A deleted task follows too, to be
 * right once it is restored.
 *
 * A task linked to one of the folders `moved`, or to one inside, is linked
 * to where that is now. `moved` names folders only: no file moved changes a
 * link to a folder. Of several tasks linked to one folder, the first stays the first
 * (`LinkedTasks.linkedTo`): their changes are made one after another.
 *
 * A task that was linked to where another's folder goes, and does not move
 * itself, had lost its own there: it is linked to none now, or the folder
 * would be taken for its.
 *
 * Each description becomes what `relinked` makes of it, with its links
 * pointing where they did. `followed` are the IDs of the tasks that followed
 * this very move before: neither of the last two is done to them again.
 */
export const tasksAfterMove = (
  file: TasksFile,
  moved: Moved,
  { at, newId, by }: Omit<ChangeStamp, "changeId"> & { readonly newId: () => string },
  {
    relinked = (description) => description,
    followed = new Set(),
  }: {
    readonly relinked?: (description: string) => string;
    readonly followed?: ReadonlySet<string>;
  } = {},
): TasksFile => {
  /** What becomes of each description that changes, by the task's ID. */
  const descriptions = new Map(
    file.tasks.flatMap(({ id, description }) => {
      const after = description === "" || followed.has(id) ? description : relinked(description);
      return after === description ? [] : [[id, after] as const];
    }),
  );
  const links = linksIn(file).map(({ task: { id }, folder }) => {
    const to = pathAfter(folder, moved);
    return { id, folder, to, follows: to !== folder };
  });
  const taken = new Set(links.filter(({ follows }) => follows).map(({ to }) => nfc(to)));
  const changed = (last: TasksFile, id: string, edit: TaskEdit, time: number): TasksFile => {
    const description = descriptions.get(id);
    descriptions.delete(id);
    return changeTask(
      last,
      id,
      { ...edit, ...(description === undefined ? {} : { description }) },
      { at: new Date(time), changeId: newId(), ...(by === undefined ? {} : { by }) },
    );
  };
  /** When the next task linked to each folder may have its change, at the earliest. */
  const next = new Map<string, number>();
  const linked = links.reduce((last, { id, folder, to, follows }) => {
    if (!follows && (!taken.has(nfc(folder)) || followed.has(id))) return last;
    const time = Math.max(at.getTime(), next.get(nfc(folder)) ?? 0);
    const after = changed(last, id, { folder: follows ? to : null }, time);
    const made = after.tasks.find((task) => task.id === id)?.changes.at(-1);
    if (made !== undefined) next.set(nfc(folder), Date.parse(made.at) + 1);
    return after;
  }, file);
  return [...descriptions.keys()].reduce((last, id) => changed(last, id, {}, at.getTime()), linked);
};

/** The IDs of the tasks whose descriptions `after` has otherwise than `before`, of which it is a move's (`tasksAfterMove`). */
export const redescribed = (before: TasksFile, after: TasksFile): readonly string[] => {
  const were = new Map(before.tasks.map((task) => [task.id, task.description]));
  return after.tasks.flatMap(({ id, description }) => (were.get(id) === description ? [] : [id]));
};
