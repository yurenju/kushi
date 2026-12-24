// What the tasks (任務庫) say of the task lines in a note's text, for the two
// that write a note from what they were given rather than from an editor.
// Putting an old version back (`withTasksNow`): its lines are not to take the
// tasks back in time. And merging a note both sides changed where one of them only followed its tasks
// (`mergeByTasks`): the tasks of both, which each side has in its own tasks
// file, tell what its task lines are to say, whichever file is synced first.
import { type NotePath } from "../core/vault/index.ts";
import { mergeTasks, parseTasksFile } from "../core/tasks/index.ts";
import { followTasks, mergeByTasks, pastTexts, sayingAs } from "../editor/core/index.ts";
import { encodeUtf8 } from "../lib/utf8/index.ts";
import { mergerFor } from "../core/merging/index.ts";
import { exceededLimit, SIZE_LIMITS } from "./limits.ts";

/** What two versions of a note come to, both changed from `base`; undefined when they cannot be merged. */
type NoteMerge = (theirs: string, ours: string, base: string) => string | undefined;

/** Whether `text`, a note's, may have a line linked to a task: without one there is nothing to merge by. */
export const mayHaveTaskLines = (text: string): boolean => text.includes("^t-");

/** What two versions of a file come to; undefined when they cannot be merged. */
export type FileMerge = (theirs: string, ours: string) => string | undefined;

/** How the file at `path` is merged whatever it was before (`mergerFor`); undefined when it is not. */
export const fileMergeAt = (path: NotePath): FileMerge | undefined => {
  const merger = mergerFor(path);
  if (merger === undefined) return undefined;
  return (theirs, ours) => {
    const merged = merger(theirs, ours);
    return merged._tag === "Ok" ? merged.value : undefined;
  };
};

/** What the merged tasks files of both sides make of a note. */
type TasksMerge = {
  readonly merge: NoteMerge;
  /** What a note with the text `theirs` or `ours` may have been before, the likeliest first. */
  readonly before: (theirs: string, ours: string) => Iterable<string>;
};

/**
 * How a note is merged by the tasks of both sides, given the texts of their
 * tasks files, when there are any. Undefined when either file cannot be read.
 */
export const noteMergeBy = (tasks: {
  readonly theirs: string | undefined;
  readonly ours: string | undefined;
}): TasksMerge | undefined => {
  const texts = [tasks.theirs, tasks.ours].filter((text) => text !== undefined);
  const files = texts.flatMap((text) => {
    const parsed = parseTasksFile(text);
    return parsed._tag === "Ok" ? [parsed.value] : [];
  });
  const [first, ...rest] = files;
  if (first === undefined || files.length < texts.length) return undefined;
  const file = rest.reduce(mergeTasks, first);
  return {
    merge: (theirs, ours, base) => mergeByTasks(theirs, ours, file, base),
    before: function* (theirs, ours) {
      yield sayingAs(theirs, ours);
      yield sayingAs(ours, theirs);
      yield* pastTexts(theirs, file);
      yield* pastTexts(ours, file);
    },
  };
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
