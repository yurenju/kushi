// The task store (任務庫) as the server handles it for agents: what it says
// of a task, and why it cannot do what was asked.
import { z } from "zod";
import {
  changeTask,
  type ChangeStamp,
  cleanDescription,
  closesCycle,
  type Day,
  descriptionChangeOf,
  linkedTasksIn,
  mainNotesIn,
  openBelow,
  parentsOf,
  type ParseTasksError,
  statusSince,
  tagsIn,
  type Task,
  type TaskEdit,
  type TasksFile,
} from "@kushi/core/core/tasks/index.ts";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import {
  type AsyncResult,
  err,
  fail,
  gen,
  match,
  ok,
  panic,
  type Result,
} from "@kushi/core/lib/result/index.ts";
import { decodeUtf8 } from "@kushi/core/lib/utf8/index.ts";
import type { ContentHash } from "@kushi/core/sync/protocol.ts";
import { type LinkingVault, type LinkPlan, type LinkProblem, planLink } from "./linking.ts";

/** A task as it is now, without its changes. A plain object: it crosses the RPC boundary. */
export type TaskSummary = Pick<
  Task,
  "id" | "title" | "tags" | "description" | "status" | "day" | "folder"
> & {
  /** What its description is changed at (`descriptionVersion`). */
  readonly version: string;
  /** When it was done or cancelled, in ISO 8601; only then. */
  readonly finishedAt?: string;
  /** The day it was done or cancelled on (完成日期), when one was given; `finishedAt` is when it was said. */
  readonly finishedOn?: Day;
  /** The task it is under, as it is shown: null too when that is deleted. */
  readonly parent: string | null;
  /** The main note (主筆記) of its folder; null when there is none, or it is another task's. */
  readonly mainNote: NotePath | null;
};

/**
 * The version of the task's description: the ID of the change that made it
 * what it is, also by moving it to the main note, or of the one that added the task. Not of the last change of
 * any kind: a device that was offline may put a description of its own before
 * that one, and an agent that read the task earlier would not be told.
 */
export const descriptionVersion = (task: Task): string => {
  const { id, changes } = task;
  const change =
    descriptionChangeOf(task) ??
    changes.findLast(({ set }) => set.description !== undefined) ??
    changes[0];
  return change?.id ?? panic(`The task ${id} has no change.`);
};

/** Tells what a task of `file` is now, `mainNotes` being the vault's notes that may be main notes. */
export const summariesIn = (
  file: TasksFile,
  mainNotes: readonly NotePath[],
): ((task: Task) => TaskSummary) => {
  const shown = new Set(file.tasks.flatMap(({ id, deleted }) => (deleted ? [] : [id])));
  const linked = linkedTasksIn(file);
  const notes = mainNotesIn(mainNotes);
  return (task) => {
    const { folder, parent } = task;
    const isIts = folder !== null && linked.linkedTo(folder)[0]?.id === task.id;
    return {
      id: task.id,
      title: task.title,
      tags: task.tags,
      description: task.description,
      status: task.status,
      day: task.day,
      version: descriptionVersion(task),
      ...(task.status === "open" ? {} : { finishedAt: statusSince(task).toISOString() }),
      ...(task.finishedOn === null ? {} : { finishedOn: task.finishedOn }),
      parent: parent !== null && shown.has(parent) ? parent : null,
      folder,
      mainNote: (isIts ? notes.of(folder) : undefined) ?? null,
    };
  };
};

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

/** Why a task cannot be under the one asked for. */
export type ParentProblem = {
  readonly error: "parent_not_found" | "parent_below_task" | "parent_finished";
};

/** Whether a task can be added under `parent`: any but a deleted one, as in the app. */
export const parentThere = (
  file: TasksFile,
  parent: string | null,
): Result<Task | undefined, ParentProblem> => {
  if (parent === null) return ok(undefined);
  const found = file.tasks.find(({ id, deleted }) => id === parent && !deleted);
  return found === undefined ? err({ error: "parent_not_found" }) : ok(found);
};

/** Whether `task` can be moved under `parent`: not itself, nor one below it, nor one finished, which the app does not offer. */
const canBeUnder = (
  file: TasksFile,
  task: Task,
  parent: string | null,
): Result<undefined, ParentProblem> =>
  gen(function* () {
    if (parent === task.parent) return undefined;
    const above = yield* parentThere(file, parent);
    if (closesCycle(parentsOf(file), task.id, parent)) {
      return yield* fail({ error: "parent_below_task" as const });
    }
    return above === undefined || above.status === "open"
      ? undefined
      : yield* fail({ error: "parent_finished" as const });
  });

/** What becomes of the open tasks below one that is done or cancelled. */
export const OPEN_BELOW = ["mark_done", "cancel", "leave_open"] as const;
type OpenBelow = (typeof OPEN_BELOW)[number];

/** What an agent asks of one task. A plain object: it crosses the RPC boundary. */
export type TaskUpdate = {
  /** Its `folder` is one there is, or one to make. */
  readonly edit: TaskEdit;
  /** The version (`descriptionVersion`) a new description is for. */
  readonly version?: string | undefined;
  readonly openBelow?: OpenBelow | undefined;
  /** The user's day, for the template of a new main note. */
  readonly today?: Day | undefined;
};

/** The tasks as a change leaves them, and the main note written with them. */
export type ChangedTasks = { readonly file: TasksFile; readonly note?: LinkPlan["note"] };

/** The tasks of `file` once the task `id` is as `update` asks, by the rules of the app; nothing of it when any part cannot be. */
export const updateTaskIn = (
  file: TasksFile,
  id: string,
  { edit, version, openBelow: becoming, today }: TaskUpdate,
  newStamp: () => ChangeStamp,
  vault: () => LinkingVault,
): Result<ChangedTasks, TaskProblem> =>
  gen(function* () {
    const task = file.tasks.find((one) => one.id === id && !one.deleted);
    if (task === undefined) return yield* fail({ error: "not_found" as const });
    const { status, finishedOn, parent, folder: wanted } = edit;
    if (finishedOn !== undefined && (status ?? task.status) === "open") {
      return yield* fail({ error: "not_finished" as const });
    }
    if (edit.description !== undefined && task.folder !== null) {
      const paths = vault().entries.map(({ path }) => path);
      const { mainNote } = summariesIn(file, paths)(task);
      return yield* fail({
        error: "described_by_main_note" as const,
        folder: task.folder,
        mainNote,
      });
    }
    // Only now: of a linked task there is no version to go and get.
    if (edit.description !== undefined && version === undefined) {
      return yield* fail({ error: "invalid_request" as const });
    }
    yield* descriptionConflict(task, edit, version);
    if (parent !== undefined) yield* canBeUnder(file, task, parent);
    const below = status === undefined || status === "open" ? [] : openBelow(file, id);
    if (below.length > 0 && becoming === undefined && status !== task.status) {
      const tasks = below.map(({ id: one, title }) => ({ id: one, title }));
      return yield* fail({ error: "open_tasks_below" as const, tasks });
    }
    const plan =
      wanted === undefined || wanted === null
        ? undefined
        : yield* planLink(file, task, wanted, today, vault());
    const changed = changeTask(
      file,
      id,
      plan === undefined ? edit : { ...edit, folder: plan.folder },
      newStamp(),
      plan === undefined ? undefined : descriptionChangeOf(task)?.id,
    );
    const become = becoming === "mark_done" ? "done" : "cancelled";
    const all =
      becoming === undefined || becoming === "leave_open"
        ? changed
        : below.reduce(
            (last, one) =>
              changeTask(
                last,
                one.id,
                { status: become, ...(finishedOn === undefined ? {} : { finishedOn }) },
                newStamp(),
              ),
            changed,
          );
    return { file: all, note: plan?.note };
  });

/** Why a task was not added or changed. */
export type TaskProblem =
  | TasksFileProblem
  | VersionConflict
  /** A new description came without the version it is for. */
  | { readonly error: "invalid_request" }
  | LinkProblem
  | ParentProblem
  /** The task is linked to a folder: its description is the main note, null when there is none there. */
  | {
      readonly error: "described_by_main_note";
      readonly folder: NotePath;
      readonly mainNote: NotePath | null;
    }
  /** Tasks below it are still to do, and it was not said what becomes of them. */
  | {
      readonly error: "open_tasks_below";
      readonly tasks: readonly { readonly id: string; readonly title: string }[];
    }
  /** The task is open: there is no day it was finished on. */
  | { readonly error: "not_finished" }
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
  | {
      readonly _tag: "Ok";
      /** With `mainNoteCreated` when linking it to a folder made the main note. */
      readonly value: TaskSummary & { readonly mainNoteCreated?: true };
    }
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
  // And by those from before there were subtasks and linked folders. An added task has no folder.
  parent: z.string().nullable().default(null),
  folder: z.null().default(null),
  mainNote: z.null().default(null),
});

/** The task an `add_task` answered with, as kept for its idempotency key. */
export const addedTaskOf = (stored: string): TaskSummary => {
  const added = ADDED.safeParse(JSON.parse(stored));
  // Its tags are read from its title, as ever: those kept from before are without.
  return added.success
    ? { ...added.data, tags: tagsIn(added.data.title) }
    : panic("A kept added task is broken.");
};
