/**
 * Keeping the task lines of a note and their tasks the same (#500). The task
 * store is the original and a line a copy of its title and status, but a
 * line can be changed too: here, or in another program. What both said when
 * they last matched tells which of the two changed since.
 */
import { cleanTitle, type Task, type TaskEdit, type TasksFile } from "../../core/tasks/index.ts";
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

/** What a task and its lines said when they last matched, and the IDs of the changes the task had then. */
export type MatchedTask = Checkbox & { readonly known: readonly string[] };

/** What each task and its lines in one note said when they last matched, by the task's ID. */
export type Matched = ReadonlyMap<string, MatchedTask>;

const changeIds = (task: Task): readonly string[] => task.changes.map(({ id }) => id);

/** `matched`, its tasks known to have the changes they have in `file`: those made of what the lines said, too. */
export const knowing = (matched: Matched, file: TasksFile): Matched => {
  const tasks = new Map(file.tasks.map((task) => [task.id, task]));
  return new Map(
    [...matched].map(([id, was]) => {
      const task = tasks.get(id);
      return [id, task === undefined ? was : { ...was, known: changeIds(task) }];
    }),
  );
};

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
 * A line that says what the task did in the meantime, `since`, was changed by
 * another device that followed it, and is only behind.
 */
const settle = <Value>(
  inLines: readonly Value[],
  inTask: Value,
  matched: Value | undefined,
  since: readonly (Value | undefined)[],
) => {
  const changed =
    matched === undefined
      ? undefined
      : inLines.find((value) => value !== inTask && value !== matched && !since.includes(value));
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
    const known = new Set(before?.known);
    const since = task.changes.filter((change) => !known.has(change.id)).map(({ set }) => set);

    const waiting = (line: TaskLine) => before !== undefined && typing.has(line.line);

    const settled = its.filter((line) => !waiting(line));
    const typed = settled.flatMap((line) => cleanTitle(line.title) ?? []);
    const taskTitle = cleanTitle(task.title) ?? task.title;
    const title = settle(
      typed,
      taskTitle,
      before?.title,
      since.map((set) => (set.title === undefined ? undefined : cleanTitle(set.title))),
    );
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
      since.map((set) => set.status),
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
      known: changeIds(task),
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
 * what `before` has. `all` when no line differs from a task there is.
 */
export const matchedIn = (
  text: string,
  file: TasksFile,
  before: Matched,
): { readonly matched: Matched; readonly all: boolean } => {
  const tasks = new Map(file.tasks.flatMap((task) => (task.deleted ? [] : [[task.id, task]])));
  const matched = new Map<string, MatchedTask>();
  let all = true;
  for (const [id, lines] of Map.groupBy(taskLinesIn(text), (line) => line.id)) {
    const task = tasks.get(id);
    const was = before.get(id);
    if (task === undefined) {
      if (was !== undefined) matched.set(id, was);
      continue;
    }
    const own = cleanTitle(task.title);
    const title = lines.every((line) => cleanTitle(line.title) === own) ? own : undefined;
    const status = lines.every((line) => line.status === task.status) ? task.status : undefined;
    if (title !== undefined && status !== undefined) {
      matched.set(id, { title, status, known: changeIds(task) });
      continue;
    }
    all = false;
    if (was !== undefined) {
      matched.set(id, { ...was, title: title ?? was.title, status: status ?? was.status });
    }
  }
  return { matched, all };
};

/** The line of `other` each of `lines` goes with: of the same task, the first with the first and so on. */
const counterpartsIn = (other: string, lines: readonly TaskLine[]) => {
  const others = Map.groupBy(taskLinesIn(other), ({ id }) => id);
  return lines.map((line) => ({ line, other: others.get(line.id)?.shift() }));
};

/** `text` with its task lines saying what those of the same tasks in `other` do. */
export const sayingAs = (text: string, other: string): string =>
  withTaskLines(text, (lines) =>
    counterpartsIn(other, lines).flatMap(({ line, other: its }) =>
      its === undefined
        ? []
        : [
            {
              line: line.line,
              ...(its.title === line.title ? {} : { title: its.title }),
              ...(its.status === line.status ? {} : { status: its.status }),
            },
          ],
    ),
  );

/** Whether two texts of a note differ in nothing but what their task lines say. */
const sameButTaskLines = (a: string, b: string): boolean => {
  const blank = (text: string) =>
    withTaskLines(text, (lines) => lines.map(({ line }) => ({ line, title: "", status: "open" })));
  return a === b || blank(a) === blank(b);
};

/** How many moments of its tasks `pastTexts` goes back. */
const MOMENTS = 200;

/**
 * What the note `text` may have been before its task lines last followed
 * their tasks in `file`: with them saying what the tasks did after each of
 * their changes, the latest first.
 */
export function* pastTexts(text: string, file: TasksFile): Generator<string> {
  const ids = new Set(taskLinesIn(text).map(({ id }) => id));
  const changes = new Map(
    file.tasks.flatMap((task) => (ids.has(task.id) ? [[task.id, task.changes]] : [])),
  );
  const moments = new Set([...changes.values()].flat().map(({ at }) => Date.parse(at)));
  for (const moment of [...moments].toSorted((a, b) => b - a).slice(0, MOMENTS)) {
    yield withTaskLines(text, (lines) =>
      lines.flatMap((line) => {
        const made = changes.get(line.id)?.filter(({ at }) => Date.parse(at) <= moment) ?? [];
        const title = made.findLast(({ set }) => set.title !== undefined)?.set.title;
        const status = made.findLast(({ set }) => set.status !== undefined)?.set.status;
        return [
          {
            line: line.line,
            ...(title === undefined || titleIn(title) === titleIn(line.title)
              ? {}
              : { title: titleIn(title) }),
            ...(status === undefined || status === line.status ? {} : { status }),
          },
        ];
      }),
    );
  }
}

/** The task lines of the note `text`, each by its task and which of that task's lines it is. */
const linesByPlace = (text: string): ReadonlyMap<string, TaskLine> => {
  const seen = new Map<string, number>();
  return new Map(
    taskLinesIn(text).map((line) => {
      const nth = seen.get(line.id) ?? 0;
      seen.set(line.id, nth + 1);
      return [`${line.id} ${nth}`, { ...line, title: titleIn(line.title) }];
    }),
  );
};

/** A line's title as its task would have it, empty for none. */
const titleIn = (title: string): string => cleanTitle(title) ?? "";

/**
 * What one field of a line comes to, `sides` having changed it, or not, from
 * `was`; undefined when only a person can tell. `task` is what the field of
 * the task is now, and all it was, in order.
 */
const mergeField = <Value>(
  sides: readonly Value[],
  was: Value | undefined,
  task: { readonly now: Value; readonly had: readonly (Value | undefined)[] } | undefined,
): { readonly value: Value } | undefined => {
  const changed = [...new Set(sides)].filter((value) => value !== was);
  const [first, second] = changed;
  // As it was in both: what it lacks of its task, it follows once the note is opened.
  if (first === undefined) return sides[0] === undefined ? undefined : { value: sides[0] };
  /**
   * Whether the side that says `value` only followed the task, which said so
   * after what the line did, though it may say something else by now.
   */
  const followed = (value: Value) =>
    task !== undefined && task.had.lastIndexOf(value) > task.had.indexOf(was);
  if (task !== undefined && changed.every(followed)) return { value: task.now };
  // Written in the line itself: it stays there, for its task to follow once the note is opened.
  return second === undefined ? { value: first } : undefined;
};

/**
 * Merges a note changed in two places since it was `base`, where one of them
 * changed only what its task lines say: a note is changed so without anyone
 * writing in it, when it follows its tasks, and must not get a conflict copy
 * for that. The other's changes stay, and each line says what its task in
 * `file`, both places' merged, does, unless something else was written in it.
 * Undefined when both changed more, or one line was given two things the
 * task does not know: one would be lost.
 */
export const mergeByTasks = (
  theirs: string,
  ours: string,
  file: TasksFile,
  base: string,
): string | undefined => {
  if (theirs === ours) return theirs;
  const written = sameButTaskLines(ours, base)
    ? theirs
    : sameButTaskLines(theirs, base) || sameButTaskLines(theirs, ours)
      ? ours
      : undefined;
  if (written === undefined) return undefined;
  const before = linesByPlace(base);
  const sidesOf = Map.groupBy(
    [theirs, ours].flatMap((text) => [...linesByPlace(text)]),
    ([place]) => place,
  );
  const places = linesByPlace(written);
  const tasks = new Map(file.tasks.map((task) => [task.id, task]));
  const changes: TaskLineChange[] = [];
  for (const [place, sides] of sidesOf) {
    const was = before.get(place);
    const lines = sides.map(([, line]) => line);
    const task = tasks.get(lines[0]?.id ?? "");
    const had = task?.changes.map(({ set }) => set) ?? [];
    const title = mergeField(
      lines.map((line) => line.title),
      was?.title,
      task && {
        now: titleIn(task.title),
        had: had.flatMap((set) => (set.title === undefined ? [] : titleIn(set.title))),
      },
    );
    const status = mergeField(
      lines.map((line) => line.status),
      was?.status,
      task && { now: task.status, had: had.flatMap((set) => set.status ?? []) },
    );
    if (title === undefined || status === undefined) return undefined;
    const line = places.get(place);
    if (line !== undefined) {
      changes.push({
        line: line.line,
        ...(title.value === line.title ? {} : { title: title.value }),
        ...(status.value === line.status ? {} : { status: status.value }),
      });
      continue;
    }
    // Taken out on one side: what the other wrote in it, which its task does not know, would be lost.
    const isKept = <Value>(now: Value, once: Value | undefined, inTask: Value | undefined) =>
      now === once || now === inTask;
    if (
      !isKept(title.value, was?.title, task && titleIn(task.title)) ||
      !isKept(status.value, was?.status, task?.status)
    ) {
      return undefined;
    }
  }
  return withTaskLines(written, () =>
    changes.filter(({ title, status }) => title !== undefined || status !== undefined),
  );
};
