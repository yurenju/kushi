/**
 * Keeping the task lines of a note and their tasks the same (#500). The task
 * store is the original and a line a copy of its title and status, but a
 * line can be changed too: here, or in another program. What both said when
 * they last matched tells which of the two changed since.
 */
import { cleanTitle, type TaskEdit, type TasksFile } from "../../core/tasks/index.ts";
import { withoutBom } from "./link-sources.ts";
import { serializeNoteText } from "./note-text.ts";
import { caret } from "./selection.ts";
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

/** The note `text` with what `changesOf` gives for its task lines, every other byte as it is. */
const withTaskLines = (
  text: string,
  changesOf: (lines: readonly TaskLine[]) => readonly TaskLineChange[],
): string => {
  const body = withoutBom(text);
  const note = parseNote(body);
  const changes = changesOf(taskLinesOf(note));
  if (changes.length === 0) return text;
  const { state } = setTaskLines({ note, selection: caret(0, 0) }, changes);
  return text.slice(0, text.length - body.length) + serializeNoteText(state.note);
};

/** The note `text` with each of its task lines saying what its task in `file` does. */
export const followTasks = (text: string, file: TasksFile): string =>
  withTaskLines(text, (lines) => alignTaskLines(lines, file, new Map()).lines);

const taskLinesIn = (text: string): readonly TaskLine[] => taskLinesOf(parseNote(withoutBom(text)));

/**
 * What the task lines of the note `text` and their tasks in `file` both say,
 * for `alignTaskLines` later on; where they differ, or there is no such task,
 * what `before` has. `all` when they differ nowhere.
 */
export const matchedIn = (
  text: string,
  file: TasksFile,
  before: Matched,
): { readonly matched: Matched; readonly all: boolean } => {
  const tasks = new Map(file.tasks.flatMap((task) => (task.deleted ? [] : [[task.id, task]])));
  const matched = new Map<string, Checkbox>();
  let all = true;
  for (const [id, lines] of Map.groupBy(taskLinesIn(text), (line) => line.id)) {
    const task = tasks.get(id);
    const was = before.get(id);
    const own = task === undefined ? undefined : cleanTitle(task.title);
    const title = lines.every((line) => cleanTitle(line.title) === own) ? own : undefined;
    const status = lines.every((line) => line.status === task?.status) ? task?.status : undefined;
    if (title === undefined || status === undefined) all = false;
    const now = { title: title ?? was?.title, status: status ?? was?.status };
    if (now.title !== undefined && now.status !== undefined) {
      matched.set(id, { title: now.title, status: now.status });
    }
  }
  return { matched, all };
};

/** The line of `other` each of `lines` goes with: of the same task, the first with the first and so on. */
const counterpartsIn = (other: string, lines: readonly TaskLine[]) => {
  const others = Map.groupBy(taskLinesIn(other), ({ id }) => id);
  return lines.map((line) => ({ line, other: others.get(line.id)?.shift() }));
};

/**
 * Whether what each task line of `text` says, where it is not what `other`
 * does, is what its task in `file` is, or once was: the tasks know it all.
 */
const isKnown = (text: string, other: string, file: TasksFile): boolean => {
  const tasks = new Map(file.tasks.map((task) => [task.id, task]));
  return counterpartsIn(other, taskLinesIn(text)).every(({ line, other: its }) => {
    const said = tasks.get(line.id)?.changes.map(({ set }) => set) ?? [];
    const title = cleanTitle(line.title);
    return (
      (its?.title === line.title ||
        said.some((set) => set.title !== undefined && cleanTitle(set.title) === title)) &&
      (its?.status === line.status || said.some(({ status }) => status === line.status))
    );
  });
};

/** `text` with its task lines saying what those of the same tasks in `other` do. */
const sayingAs = (text: string, other: string): string =>
  withTaskLines(text, (lines) =>
    counterpartsIn(other, lines).flatMap(({ line: { line }, other: its }) =>
      its === undefined ? [] : [{ line, title: its.title, status: its.status }],
    ),
  );

/** Whether two texts of a note differ in nothing but what their task lines say. */
export const sameButTaskLines = (a: string, b: string): boolean => sayingAs(a, b) === b;

/**
 * Merges a note changed in two places where what one of them changed is only
 * what its task lines say, which the tasks of `file`, both places' merged,
 * know: the other's changes, with the lines saying what the tasks do. A note
 * is changed so without anyone writing in it, when it follows its tasks, and
 * must not get a conflict copy for that. `wasBase` tells whether a text is
 * what both came from, or that with task lines saying something else. Undefined when both changed more, or when a line says
 * what the tasks never did, which would be lost.
 */
export const mergeByTasks = (
  theirs: string,
  ours: string,
  file: TasksFile,
  wasBase: (text: string) => boolean,
): string | undefined => {
  if (theirs === ours) return theirs;
  // Whoever changed only task lines has the base's text once those say what the other's do.
  const written =
    sameButTaskLines(theirs, ours) || wasBase(sayingAs(ours, theirs))
      ? theirs
      : wasBase(sayingAs(theirs, ours))
        ? ours
        : undefined;
  if (written === undefined || !isKnown(theirs, ours, file) || !isKnown(ours, theirs, file))
    return undefined;
  return followTasks(written, file);
};
