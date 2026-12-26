import { subtasksIn } from "@kushi/core/core/tasks/index.ts";
import { isCommandShiftOnly } from "../../editor/view/index.ts";
import { taskPageAt, useOpening } from "../panes/panes.tsx";
import { TaskBoxIcon } from "../icons.tsx";
import type { LinkedTask } from "./linked-tasks.ts";
import { STATUS_NAMES } from "./task-check.tsx";
import { useTaskStore } from "./task-store.ts";
import { t } from "../../lib/i18n/index.ts";
import { taskFoldersMessages } from "./task-folders.messages.ts";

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
  const { id, title, status, mainNote } = props.linked;
  const opening = useOpening();
  const store = useTaskStore();
  const label = t(
    mainNote === undefined
      ? taskFoldersMessages.opensOnTaskPage
      : taskFoldersMessages.opensMainNote,
    { title, status: t(STATUS_NAMES[status]) },
  );
  const open = (beside: boolean) => {
    const go = beside ? opening.openBeside : opening.open;
    if (mainNote !== undefined) {
      go({ kind: "file", path: mainNote });
      return;
    }
    // A subtask is in the row of the topmost task above it.
    const { file } = store.getSnapshot();
    const task = file.tasks.find((one) => one.id === id);
    const top = task && subtasksIn(file).above(task)[0];
    go(taskPageAt(top?.id ?? id));
  };
  return (
    <button
      type="button"
      id={props.id}
      className="linked-task"
      data-task-state={status}
      tabIndex={props.tabIndex}
      aria-label={label}
      title={label}
      onClick={(event) => {
        // Not a click on the folder's row, which it is in.
        event.stopPropagation();
        open(isCommandShiftOnly(event));
      }}
    >
      <TaskBoxIcon status={status} />
    </button>
  );
};
