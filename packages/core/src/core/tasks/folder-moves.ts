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
 */
export const followFolders = (
  file: TasksFile,
  moved: Moved,
  { at, newId, by }: Omit<ChangeStamp, "changeId"> & { readonly newId: () => string },
): TasksFile => {
  /** When the next task linked to each folder may have its change, at the earliest. */
  const next = new Map<string, number>();
  return linksIn(file).reduce((followed, { task: { id }, folder }) => {
    const to = pathAfter(folder, moved);
    if (to === folder) return followed;
    const stamp = {
      at: new Date(Math.max(at.getTime(), next.get(nfc(folder)) ?? 0)),
      changeId: newId(),
      ...(by === undefined ? {} : { by }),
    };
    const changed = changeTask(followed, id, { folder: to }, stamp);
    const made = changed.tasks.find((task) => task.id === id)?.changes.at(-1);
    if (made !== undefined) next.set(nfc(folder), Date.parse(made.at) + 1);
    return changed;
  }, file);
};
