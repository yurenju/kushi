import { type Moved, pathAfter } from "../vault/moving.ts";
import { nfc } from "../vault/note-path.ts";
import { linksIn } from "./linked-folder.ts";
import { changeTask, type ChangeStamp, type TasksFile } from "./task.ts";

/**
 * `file` with each task linked to one of the folders `moved`, or to one
 * inside, linked to where that is now, as one change; `file` itself when
 * none is. A deleted task follows too, to find its folder once it is
 * restored. `moved` names folders only: no file moved changes a link.
 *
 * Of several tasks linked to one folder, the first stays the first
 * (`LinkedTasks.linkedTo`): their changes are made one after another.
 *
 * A task that was linked to where another's folder goes, and does not move
 * itself, had lost its own there: it is linked to none now, or the folder
 * would be taken for its. Not one of `followed`, the IDs of the tasks that
 * followed this very move before.
 */
export const followFolders = (
  file: TasksFile,
  moved: Moved,
  { at, newId, by }: Omit<ChangeStamp, "changeId"> & { readonly newId: () => string },
  followed: ReadonlySet<string> = new Set(),
): TasksFile => {
  const links = linksIn(file).map(({ task: { id }, folder }) => {
    const to = pathAfter(folder, moved);
    return { id, folder, to, follows: to !== folder };
  });
  const taken = new Set(links.filter(({ follows }) => follows).map(({ to }) => nfc(to)));
  /** When the next task linked to each folder may have its change, at the earliest. */
  const next = new Map<string, number>();
  return links.reduce((last, { id, folder, to, follows }) => {
    if (!follows && (!taken.has(nfc(folder)) || followed.has(id))) return last;
    const stamp = {
      at: new Date(Math.max(at.getTime(), next.get(nfc(folder)) ?? 0)),
      changeId: newId(),
      ...(by === undefined ? {} : { by }),
    };
    const changed = changeTask(last, id, { folder: follows ? to : null }, stamp);
    const made = changed.tasks.find((task) => task.id === id)?.changes.at(-1);
    if (made !== undefined) next.set(nfc(folder), Date.parse(made.at) + 1);
    return changed;
  }, file);
};
