import { useMemo, useSyncExternalStore } from "react";
import {
  linkedTasksIn,
  type MainNotes,
  type Task,
  type TasksFile,
  taskName,
} from "@kushi/core/core/tasks/index.ts";
import { nfc, type NotePath } from "@kushi/core/core/vault/index.ts";
import { useVaultListing, type VaultListing } from "../vault/vault-listing.ts";
import { type TaskStore, useTaskStore } from "./task-store.ts";

/** What the tree shows of the task a folder is linked to (連結目錄), called by its name, and its main note (主筆記), if there is one. */
export type LinkedTask = Pick<Task, "id" | "title" | "status"> & {
  readonly mainNote: NotePath | undefined;
};

/** Tells the task each folder is linked to; undefined for any other folder. */
export type LinkedTaskOf = (folder: NotePath) => LinkedTask | undefined;

const sameTasks = (
  a: ReadonlyMap<string, LinkedTask>,
  b: ReadonlyMap<string, LinkedTask>,
): boolean =>
  a.size === b.size &&
  [...a].every(([folder, { id, title, status, mainNote }]) => {
    const other = b.get(folder);
    return (
      other?.id === id &&
      other.title === title &&
      other.status === status &&
      other.mainNote === mainNote
    );
  });

/**
 * The tasks folders are linked to, as the tasks and the vault are now. `of`
 * is the same until something in it changes: any other change of the tasks,
 * and every save of them, draws none of the folders anew.
 */
export const createLinkedTasks = (options: {
  readonly store: Pick<TaskStore, "getSnapshot" | "subscribe">;
  readonly listing: Pick<VaultListing, "mainNotes" | "subscribe">;
}): {
  readonly of: () => LinkedTaskOf;
  /** Calls `listener` each time either changes, `of` maybe not. Returns a function that unsubscribes. */
  readonly subscribe: (listener: () => void) => () => void;
} => {
  const { store, listing } = options;
  let from: { readonly file: TasksFile; readonly notes: MainNotes } | undefined;
  let tasks: ReadonlyMap<string, LinkedTask> = new Map();
  let taskOf: LinkedTaskOf = () => undefined;
  return {
    of: () => {
      const { file } = store.getSnapshot();
      const notes = listing.mainNotes();
      if (from?.file === file && from.notes === notes) return taskOf;
      from = { file, notes };
      const linked = linkedTasksIn(file);
      const found = new Map(
        linked.folders.flatMap((folder) =>
          linked
            .linkedTo(folder)
            .slice(0, 1)
            .map((task) => [
              nfc(folder),
              {
                id: task.id,
                title: taskName(task),
                status: task.status,
                mainNote: notes.of(folder),
              },
            ]),
        ),
      );
      if (sameTasks(found, tasks)) return taskOf;
      tasks = found;
      taskOf = (folder) => found.get(nfc(folder));
      return taskOf;
    },
    subscribe: (listener) => {
      const stops = [store.subscribe(listener), listing.subscribe(listener)];
      return () => {
        for (const stop of stops) stop();
      };
    },
  };
};

/** `createLinkedTasks` of the open vault. */
export const useLinkedTaskOf = (): LinkedTaskOf => {
  const store = useTaskStore();
  const listing = useVaultListing();
  const linked = useMemo(() => createLinkedTasks({ store, listing }), [store, listing]);
  return useSyncExternalStore(linked.subscribe, linked.of);
};
