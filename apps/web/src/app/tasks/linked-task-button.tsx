import { useNavigate } from "@tanstack/react-router";
import { useMemo, useSyncExternalStore } from "react";
import { linkedTasksIn, mainNotesIn, subtasksIn, type Task } from "@kushi/core/core/tasks/index.ts";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { TaskBoxIcon } from "../icons.tsx";
import { useVaultListing } from "../vault/vault-listing.ts";
import { STATUS_NAMES } from "./task-check.tsx";
import { useTasks, useTaskStore } from "./task-store.ts";

/** The task a folder is linked to (連結目錄), and its main note (主筆記), if there is one. */
export type LinkedTask = { readonly task: Task; readonly mainNote: NotePath | undefined };

/** Tells the task each folder is linked to, as the tasks and the vault are now; undefined for any other folder. */
export const useLinkedTaskOf = (): ((folder: NotePath) => LinkedTask | undefined) => {
  const { file } = useTasks();
  const listing = useVaultListing();
  const files = useSyncExternalStore(listing.subscribe, listing.files);
  const tasks = useMemo(() => linkedTasksIn(file), [file]);
  const notes = useMemo(() => mainNotesIn((files?.targets ?? []).map(({ path }) => path)), [files]);
  return (folder) => {
    const task = tasks.linkedTo(folder)[0];
    return task && { task, mainNote: notes.of(folder) };
  };
};

/**
 * After the name of a linked folder: its task's box, by its status. It opens
 * the main note, or, when the folder has none, the task on the task page,
 * where that is said and put right.
 */
export const LinkedTaskButton = (props: {
  readonly linked: LinkedTask;
  readonly id?: string;
  readonly tabIndex?: number;
}) => {
  const { task, mainNote } = props.linked;
  const navigate = useNavigate();
  const store = useTaskStore();
  const label = `${task.title}，${STATUS_NAMES[task.status]}，${mainNote === undefined ? "在任務頁打開" : "打開主筆記"}`;
  const open = () => {
    if (mainNote !== undefined) {
      void navigate({ to: "/n/$", params: { _splat: mainNote } });
      return;
    }
    // A subtask is in the row of the topmost task above it.
    const [top = task] = subtasksIn(store.getSnapshot().file).above(task);
    void navigate({ to: "/tasks", search: { open: top.id } });
  };
  return (
    <button
      type="button"
      id={props.id}
      className="linked-task"
      data-task-state={task.status}
      tabIndex={props.tabIndex}
      aria-label={label}
      title={label}
      onClick={(event) => {
        // Not a click on the folder's row, which it is in.
        event.stopPropagation();
        open();
      }}
    >
      <TaskBoxIcon status={task.status} />
    </button>
  );
};
