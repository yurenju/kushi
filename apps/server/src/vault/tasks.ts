// The task store (任務庫) as the server handles it for agents: what it says
// of a task, and why it cannot do what was asked.
import { z } from "zod";
import {
  cleanDescription,
  type ParseTasksError,
  statusSince,
  type Task,
  type TaskEdit,
} from "@kushi/core/core/tasks/index.ts";
import {
  type AsyncResult,
  err,
  match,
  ok,
  panic,
  type Result,
} from "@kushi/core/lib/result/index.ts";
import { decodeUtf8 } from "@kushi/core/lib/utf8/index.ts";
import type { ContentHash } from "@kushi/core/sync/protocol.ts";

/** A task as it is now, without its changes. A plain object: it crosses the RPC boundary. */
export type TaskSummary = Pick<Task, "id" | "title" | "description" | "status" | "day"> & {
  /** What its description is changed at (`descriptionVersion`). */
  readonly version: string;
  /** When it was done or cancelled, in ISO 8601; only then. */
  readonly finishedAt?: string;
};

/**
 * The version of the task's description: the ID of the change that made it
 * what it is, or of the one that added the task. Not of the last change of
 * any kind: a device that was offline may put a description of its own before
 * that one, and an agent that read the task earlier would not be told.
 */
export const descriptionVersion = ({ id, changes }: Task): string => {
  const change = changes.findLast(({ set }) => set.description !== undefined) ?? changes[0];
  return change?.id ?? panic(`The task ${id} has no change.`);
};

export const summaryOf = (task: Task): TaskSummary => ({
  id: task.id,
  title: task.title,
  description: task.description,
  status: task.status,
  day: task.day,
  version: descriptionVersion(task),
  ...(task.status === "open" ? {} : { finishedAt: statusSince(task).toISOString() }),
});

/** The description was changed after it was read: what it is now, and its version. */
export type VersionConflict = {
  readonly error: "version_conflict";
  readonly description: string;
  readonly version: string;
};

/**
 * What is wrong with an `edit` that was made for the description at `version`:
 * nothing when it leaves the description alone, or asks for what it is already,
 * as one sent again does.
 */
export const descriptionConflict = (
  task: Task,
  edit: TaskEdit,
  version: string | undefined,
): Result<undefined, VersionConflict> => {
  const { description } = task;
  const current = descriptionVersion(task);
  if (edit.description === undefined || version === current) return ok(undefined);
  return cleanDescription(edit.description) === description
    ? ok(undefined)
    : err({ error: "version_conflict", description, version: current });
};

/** Why the tasks file cannot be used. */
export type TasksFileProblem =
  | { readonly error: "unreadable_tasks_file" }
  | { readonly error: "newer_tasks_file" };

export const problemOf = (error: ParseTasksError): TasksFileProblem =>
  match(error, {
    UnreadableTasksFile: () => ({ error: "unreadable_tasks_file" }),
    NewerTasksFile: () => ({ error: "newer_tasks_file" }),
  });

/** Why a task was not added or changed. */
export type TaskProblem =
  | TasksFileProblem
  | VersionConflict
  /** There is no such task, or it was deleted. */
  | { readonly error: "not_found" }
  /** Something that is no file, or no folder, is where the tasks file goes. */
  | { readonly error: "already_exists" }
  /** The file is over the size of a note, or would be. */
  | { readonly error: "too_large"; readonly size: number; readonly limit: number };

/**
 * The text of the tasks file R2 holds under `hash`: one over a note's size,
 * not UTF-8, or stored before the vault kept its text (`isKeptAsText`).
 */
export const tasksTextInR2 = async (
  bucket: R2Bucket,
  hash: ContentHash,
  limit = Number.POSITIVE_INFINITY,
): AsyncResult<string, Extract<TaskProblem, { error: "too_large" | "unreadable_tasks_file" }>> => {
  const object = await bucket.get(hash);
  if (object === null) return panic(`The tasks file's content ${hash} is missing from R2.`);
  const { size } = object;
  if (size > limit) {
    await object.body.cancel();
    return err({ error: "too_large", size, limit });
  }
  const text = decodeUtf8(new Uint8Array(await object.arrayBuffer()));
  return text._tag === "Ok" ? text : err({ error: "unreadable_tasks_file" });
};

/** What adding or changing a task came to: the task as it is now. A plain object, as `Outcome`. */
export type TaskOutcome =
  | { readonly _tag: "Ok"; readonly value: TaskSummary }
  | { readonly _tag: "Err"; readonly error: TaskProblem };

/** Who changes a task: `actorOf` for the vault's own logs, and the client's name for the change. */
export type TaskAuthor = { readonly actor: string; readonly clientName: string };

const ADDED = z.object({
  id: z.string(),
  title: z.string(),
  status: z.literal("open"),
  day: z.string().nullable(),
  // Left out by the answers kept from before tasks had one: no version, which is never the current one.
  description: z.string().default(""),
  version: z.string().default(""),
});

/** The task an `add_task` answered with, as kept for its idempotency key. */
export const addedTaskOf = (stored: string): TaskSummary => {
  const added = ADDED.safeParse(JSON.parse(stored));
  return added.success ? added.data : panic("A kept added task is broken.");
};
