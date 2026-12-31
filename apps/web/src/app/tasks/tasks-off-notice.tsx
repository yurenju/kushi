import { taskStorePath } from "@kushi/core/core/tasks/index.ts";
import { match } from "@kushi/core/lib/result/index.ts";
import type { TasksOff } from "@kushi/core/workflows/tasks/saved-tasks.ts";
import { unreadableText } from "../vault/unreadable-text.ts";
import { useTaskStore } from "./task-store.ts";
import "../styles/tasks.css";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import { tasksMessages } from "./tasks.messages.ts";

/** Why the tasks cannot be read or changed, in words; undefined while they are still being read. */
export const tasksOffReason = (off: TasksOff): string | undefined =>
  match(off, {
    NotRead: () => undefined,
    ReadFailed: () => t(tasksMessages.notRead),
    NewerTasksFile: ({ file }) =>
      t(file === undefined ? tasksMessages.newerUnreadable : tasksMessages.newerReadOnly),
    UnreadableTasksFile: ({ problem }) => unreadableText("tasks", taskStorePath, problem),
  });

/** In place of the box that adds tasks, while they cannot be changed: why, and 再試一次. */
export const TasksOffNotice = (props: { readonly off: TasksOff; readonly onRetry: () => void }) => {
  const reason = tasksOffReason(props.off);
  if (reason === undefined) return <p className="tasks-off">{t(tasksMessages.reading)}</p>;
  return (
    <div className="tasks-off" role="alert">
      <p>{reason}</p>
      {props.off._tag !== "NewerTasksFile" && (
        <button type="button" className="button" onClick={props.onRetry}>
          {t(commonMessages.tryAgain)}
        </button>
      )}
    </div>
  );
};

/** Above the text of a README in a folder, a task's main note (主筆記) perhaps, while the tasks file cannot be read: why its task is not there. */
export const MainNoteOffNotice = (props: { readonly off: TasksOff }) => {
  const store = useTaskStore();
  return (
    <div className="daily-tasks">
      <TasksOffNotice off={props.off} onRetry={() => void store.read()} />
    </div>
  );
};
