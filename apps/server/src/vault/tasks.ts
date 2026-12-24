// The task store (任務庫) as the server handles it for agents: what it says
// of a task, and why it cannot do what was asked.
import { type ParseTasksError, statusSince, type Task } from "@kushi/core/core/tasks/index.ts";
import { match } from "@kushi/core/lib/result/index.ts";

/** A task as it is now, without its changes. A plain object: it crosses the RPC boundary. */
export type TaskSummary = Pick<Task, "id" | "title" | "status" | "day"> & {
  /** When it was done or cancelled, in ISO 8601; only then. */
  readonly finishedAt?: string;
};

export const summaryOf = (task: Task): TaskSummary => ({
  id: task.id,
  title: task.title,
  status: task.status,
  day: task.day,
  ...(task.status === "open" ? {} : { finishedAt: statusSince(task).toISOString() }),
});

/** Why the tasks file cannot be used. */
export type TasksFileProblem = {
  readonly error: "unreadable_tasks_file" | "newer_tasks_file";
};

export const problemOf = (error: ParseTasksError): TasksFileProblem =>
  match(error, {
    UnreadableTasksFile: () => ({ error: "unreadable_tasks_file" }),
    NewerTasksFile: () => ({ error: "newer_tasks_file" }),
  });
