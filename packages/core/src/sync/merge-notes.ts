// What the tasks (任務庫) say of the task lines in a note's text, for the two
// that write a note from what they were given rather than from an editor.
// Putting an old version back (`withTasksNow`): its lines are not to take the
// tasks back in time. And merging a note both sides changed where one of them only followed its tasks
// (`mergeByTasks`): the tasks of both, which each side has in its own tasks
// file, tell what its task lines are to say, whichever file is synced first.
import { mergeTasks, parseTasksFile } from "../core/tasks/index.ts";
import { followTasks, mergeByTasks } from "../editor/core/index.ts";
import { encodeUtf8 } from "../lib/utf8/index.ts";
import { exceededLimit, SIZE_LIMITS } from "./limits.ts";

/** What two versions of a note come to; undefined when they cannot be merged. */
export type NoteMerge = (theirs: string, ours: string) => string | undefined;

/** Whether `text`, a note's, may have a line linked to a task: without one there is nothing to merge by. */
export const mayHaveTaskLines = (text: string): boolean => text.includes(" ^t-");

/**
 * How a note is merged by the tasks of both sides, given the texts of their
 * tasks files, when there are any. `wasBase` tells whether a text is what
 * both sides had before. Undefined when either file cannot be read.
 */
export const noteMergeBy = (
  tasks: { readonly theirs: string | undefined; readonly ours: string | undefined },
  wasBase: (text: string) => boolean,
): NoteMerge | undefined => {
  const texts = [tasks.theirs, tasks.ours].filter((text) => text !== undefined);
  const files = texts.flatMap((text) => {
    const parsed = parseTasksFile(text);
    return parsed._tag === "Ok" ? [parsed.value] : [];
  });
  const [first, ...rest] = files;
  if (first === undefined || files.length < texts.length) return undefined;
  const file = rest.reduce(mergeTasks, first);
  return (theirs, ours) => mergeByTasks(theirs, ours, file, wasBase);
};

/**
 * The note `text`, an older version being put back at `path`, with each of
 * its task lines saying what its task does now, as `tasksText`, the tasks
 * file, has it. As it was where there is no such file, it cannot be read, or
 * the note would be too large for it.
 */
export const withTasksNow = (path: string, text: string, tasksText: string | undefined): string => {
  if (tasksText === undefined || !mayHaveTaskLines(text)) return text;
  const tasks = parseTasksFile(tasksText);
  if (tasks._tag === "Err") return text;
  const now = followTasks(text, tasks.value);
  return exceededLimit(path, encodeUtf8(now), SIZE_LIMITS) === undefined ? now : text;
};
