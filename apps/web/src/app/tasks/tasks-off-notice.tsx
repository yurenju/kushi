import { taskStorePath } from "@kushi/core/core/tasks/index.ts";
import { match } from "@kushi/core/lib/result/index.ts";
import { unreadableText } from "../vault/unreadable-text.ts";
import { type TasksOff, useTaskStore } from "./task-store.ts";
import "../styles/tasks.css";

/** Why the tasks cannot be read or changed, in words; undefined while they are still being read. */
export const tasksOffReason = (off: TasksOff): string | undefined =>
  match(off, {
    NotRead: () => undefined,
    ReadFailed: () => "沒辦法讀取任務。",
    NewerTasksFile: ({ file }) =>
      file === undefined
        ? "這裡的任務是較新版本的 Kushi 存的，這個版本讀不懂。更新 Kushi 之後就能用。"
        : "這裡的任務是較新版本的 Kushi 存的，現在只能看。更新 Kushi 之後就能修改。",
    UnreadableTasksFile: ({ problem }) => unreadableText("tasks", taskStorePath, problem),
  });

/** In place of the box that adds tasks, while they cannot be changed: why, and 再試一次. */
export const TasksOffNotice = (props: { readonly off: TasksOff; readonly onRetry: () => void }) => {
  const reason = tasksOffReason(props.off);
  if (reason === undefined) return <p className="tasks-off">正在讀取任務…</p>;
  return (
    <div className="tasks-off" role="alert">
      <p>{reason}</p>
      {props.off._tag !== "NewerTasksFile" && (
        <button type="button" className="button" onClick={props.onRetry}>
          再試一次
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
