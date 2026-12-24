/**
 * Keeping the task lines of a note and their tasks the same (#500). The task
 * store is the original and a line a copy of its title and status, but a
 * line can be changed too: here, or in another program. What both said when
 * they last matched tells which of the two changed since.
 */
import { cleanTitle, type TaskEdit, type TasksFile } from "../../core/tasks/index.ts";
import { withoutBom } from "./link-sources.ts";
import { serializeNoteText } from "./note-text.ts";
import {
  type Checkbox,
  parseNote,
  setTaskLines,
  type TaskLine,
  type TaskLineChange,
  taskLinesOf,
} from "./task-lines.ts";

/** What each task and its lines in one note said when they last matched, by the task's ID. */
export type Matched = ReadonlyMap<string, Checkbox>;

/** What makes lines and tasks match: changes to both, and what they say after it. */
export type Alignment = {
  readonly lines: readonly TaskLineChange[];
  /** In the order to make them. */
  readonly edits: readonly { readonly id: string; readonly edit: TaskEdit }[];
  readonly matched: Matched;
};

/**
 * What one field of a task and its lines come to: a line that changed since
 * they matched changes the task. When the task changed as well, to something
 * else, the task wins, and what the line said goes into its history first.
 */
const settle = <Value>(inLines: readonly Value[], inTask: Value, matched: Value | undefined) => {
  const changed =
    matched === undefined
      ? undefined
      : inLines.find((value) => value !== inTask && value !== matched);
  if (changed === undefined) return { value: inTask, made: [] };
  return matched === inTask
    ? { value: changed, made: [changed] }
    : { value: inTask, made: [changed, inTask] };
};

/**
 * How `lines`, the task lines of a note, and the tasks of `file` come to say
 * the same. The title and the status are settled apart. Nothing is known to
 * have matched before for a task not in `matched`: then its lines follow it
 * at once. The titles of the lines in `typing` are otherwise left for later,
 * and count as not matched. A line whose task is deleted, or not there, is only text.
 */
export const alignTaskLines = (
  lines: readonly TaskLine[],
  file: TasksFile,
  matched: Matched,
  typing: ReadonlySet<number> = new Set(),
): Alignment => {
  const ids = new Set(lines.map(({ id }) => id));
  const changes = new Map<number, Partial<Checkbox>>();
  const edits: { id: string; edit: TaskEdit }[] = [];
  const now = new Map(matched);
  for (const task of file.tasks) {
    if (!ids.has(task.id) || task.deleted) continue;
    const { id } = task;
    const its = lines.filter((line) => line.id === id);
    const before = matched.get(id);

    const waiting = (line: TaskLine) => before !== undefined && typing.has(line.line);

    const settled = its.filter((line) => !waiting(line));
    const typed = settled.flatMap((line) => cleanTitle(line.title) ?? []);
    const taskTitle = cleanTitle(task.title) ?? task.title;
    const title = settle(typed, taskTitle, before?.title);
    edits.push(...title.made.map((made) => ({ id, edit: { title: made } })));
    for (const line of settled) {
      // Emptied, a line says nothing of the title, until the task has another.
      const emptied = cleanTitle(line.title) === undefined && title.value === before?.title;
      if (cleanTitle(line.title) !== title.value && !emptied) {
        changes.set(line.line, { title: title.value });
      }
    }

    const status = settle(
      its.map((line) => line.status),
      task.status,
      before?.status,
    );
    edits.push(...status.made.map((made) => ({ id, edit: { status: made } })));
    for (const line of its) {
      if (line.status === status.value) continue;
      changes.set(line.line, { ...changes.get(line.line), status: status.value });
    }

    const waits = its.some((line) => waiting(line) && cleanTitle(line.title) !== title.value);
    now.set(id, {
      title: waits ? (before?.title ?? title.value) : title.value,
      status: status.value,
    });
  }
  return {
    lines: [...changes].map(([line, change]) => ({ line, ...change })),
    edits,
    matched: now,
  };
};

/** The note `text` with each of its task lines saying what its task in `file` does. */
export const followTasks = (text: string, file: TasksFile): string => {
  const body = withoutBom(text);
  const note = parseNote(body);
  const { lines } = alignTaskLines(taskLinesOf(note), file, new Map());
  if (lines.length === 0) return text;
  const selection = { anchor: { line: 0, column: 0 }, focus: { line: 0, column: 0 } };
  const { state } = setTaskLines({ note, selection }, lines);
  return text.slice(0, text.length - body.length) + serializeNoteText(state.note);
};
