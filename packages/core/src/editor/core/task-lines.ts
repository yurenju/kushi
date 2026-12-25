/**
 * Task Lines (任務行, GLOSSARY.md): checkboxes linked to a task in the task
 * store by its ID at the end of the line, `- [ ] 買票 ^t-…`. The editor
 * never shows the ID: it is kept apart from the line's text (`Line.taskLink`)
 * so nothing typed, deleted or selected can reach into it.
 */
import type { TaskStatus } from "../../core/tasks/index.ts";
import { panic } from "../../lib/result/index.ts";
import type { Edit, EditorState } from "./edit-intents.ts";
import { changesText, type History } from "./history.ts";
import { boxCharOf, taskStateOf, taskTextFrom } from "./line-description.ts";
import { taskBoxOf } from "./list-editing.ts";
import { type Line, lineAt, type NoteText, parseNoteText } from "./note-text.ts";
import { scanBlocks } from "./blocks.ts";
import type { Position } from "./selection.ts";

/** A space, `^` and a task's ID, then only spaces, at the end of a line. */
const TASK_LINK = /[ \t]\^(t-[A-Za-z0-9-]+)[ \t]*$/;

/** `line` with the ID it ends in, if it is a checkbox with one, apart from its text. */
export const withLinkApart = (line: Line): Line => {
  if (line.taskLink !== undefined || !line.text.includes("^t-")) return line;
  const link = TASK_LINK.exec(line.text)?.[0];
  if (link === undefined) return line;
  const text = line.text.slice(0, -link.length);
  return taskTextFrom(text) === undefined ? line : { ...line, text, taskLink: link };
};

/** `text` as the editor holds it: split into lines, the ID of each task line apart from its text. */
export const parseNote = (text: string): NoteText => {
  const written = parseNoteText(text);
  const lines = written.lines.map(withLinkApart);
  if (lines.every((line, index) => line === written.lines[index])) return written;
  // In a block, a line is only what it says.
  const blocks = scanBlocks(written);
  return {
    lines: lines.map((line, index) =>
      blocks[index] === undefined ? line : lineAt(written, index),
    ),
  };
};

const idIn = (taskLink: string | undefined): string | undefined =>
  taskLink === undefined
    ? undefined
    : (TASK_LINK.exec(taskLink)?.[1] ?? panic("a line's task link holds no ID"));

/** The ID of the task line `line` of `note` is linked to; undefined for any other line. */
export const taskIdOfLine = (note: NoteText, line: number): string | undefined =>
  taskBoxOf(note, line) === undefined ? undefined : idIn(note.lines[line]?.taskLink);

/** The title of the checkbox `text`: what is after its box. */
const titleOf = (text: string): string => text.slice(taskTextFrom(text) ?? text.length).trim();

/** What a checkbox says: its title, blank when it has none, and its status. */
export type Checkbox = { readonly title: string; readonly status: TaskStatus };

/** What the checkbox on `line` of `note` says; undefined when there is none. */
export const checkboxOf = (note: NoteText, line: number): Checkbox | undefined => {
  const box = taskBoxOf(note, line);
  return box === undefined
    ? undefined
    : { title: titleOf(lineAt(note, line).text), status: box.state };
};

/** A line of a note linked to the task `id`, and what it says of it. */
export type TaskLine = Checkbox & { readonly line: number; readonly id: string };

/** Every task line of `note`, in order. */
export const taskLinesOf = (note: NoteText): readonly TaskLine[] =>
  note.lines.flatMap((_, line) => {
    const id = note.lines[line]?.taskLink === undefined ? undefined : taskIdOfLine(note, line);
    const checkbox = id === undefined ? undefined : checkboxOf(note, line);
    return id === undefined || checkbox === undefined ? [] : [{ line, id, ...checkbox }];
  });

/**
 * The task lines that say they are done or cancelled once `edit` is made to
 * `before`, and did not: a box checked, by a press or by typing in it, or a
 * line pasted.
 */
export const linesFinished = (
  before: NoteText,
  { state: { note }, change: { from, removed, inserted } }: Edit,
): readonly TaskLine[] => {
  const touched = note.lines.slice(from, from + inserted);
  if (!touched.some(({ taskLink }) => taskLink !== undefined)) return [];
  const among = (all: readonly TaskLine[], count: number) =>
    all.filter(({ line }) => line >= from && line < from + count);
  const were = among(taskLinesOf(before), removed);
  return among(taskLinesOf(note), inserted).filter(
    ({ id, status }) =>
      status !== "open" && !were.some((was) => was.id === id && was.status === status),
  );
};

/** Links the checkbox on `line` to the task `id`, or to none; the text and the selection stay. */
export const linkTask = (state: EditorState, line: number, id: string | undefined): Edit => {
  const { text, ending } = lineAt(state.note, line);
  const linked: Line = id === undefined ? { text, ending } : { text, ending, taskLink: ` ^${id}` };
  const old = taskIdOfLine(state.note, line);
  const changed = id === undefined ? old : id;
  return {
    state: { ...state, note: { lines: state.note.lines.with(line, linked) } },
    change: { from: line, removed: 1, inserted: 1 },
    ...(changed === undefined ? {} : { taskLink: { id: changed, linked: id !== undefined } }),
  };
};

/** What a task line is to say from now on; what is left out stays. */
export type TaskLineChange = Partial<Checkbox> & { readonly line: number };

/** Which lines took the place of which (`withLineReplaced`). */
export type ReplacedLines = ReadonlyMap<Line, Line>;

const lineSaying = (line: Line, { title, status }: Partial<Checkbox>): Line => {
  const from = taskTextFrom(line.text) ?? panic("a task line has no box");
  const box = line.text.slice(0, from).trimEnd();
  const marks = status === undefined ? box : `${box.slice(0, -2)}${boxCharOf(status)}]`;
  const rest = line.text.slice(box.length);
  return { ...line, text: marks + (title === undefined ? rest : ` ${title}`) };
};

/**
 * Has the lines of `changes` say what they are given, for tasks changed
 * elsewhere: no step of the undo history, in which `replaced` goes instead
 * (`withLineReplaced`).
 */
export const setTaskLines = (
  state: EditorState,
  changes: readonly TaskLineChange[],
): Edit & { readonly replaced: ReplacedLines } => {
  const lines = [...state.note.lines];
  const replaced = new Map<Line, Line>();
  for (const change of changes) {
    const old = lineAt(state.note, change.line);
    const now = lineSaying(old, change);
    lines[change.line] = now;
    replaced.set(old, now);
  }
  const touched = changes.map(({ line }) => line);
  const from = touched.length === 0 ? 0 : Math.min(...touched);
  const count = touched.length === 0 ? 0 : Math.max(...touched) - from + 1;
  return {
    state: withSelectionInside({ note: { lines }, selection: state.selection }),
    change: { from, removed: count, inserted: count },
    replaced,
  };
};

/** `state` with each end of its selection no further than the end of its line. */
const withSelectionInside = ({ note, selection }: EditorState): EditorState => {
  const inside = ({ line, column }: Position): Position => ({
    line,
    column: Math.min(column, lineAt(note, line).text.length),
  });
  return {
    note,
    selection: { anchor: inside(selection.anchor), focus: inside(selection.focus) },
  };
};

/** What the line `text` says as a checkbox; undefined when it has no box, as while that is being edited. */
const saidBy = (text: string): Checkbox | undefined => {
  const from = taskTextFrom(text);
  return from === undefined
    ? undefined
    : { title: titleOf(text), status: taskStateOf(text.slice(0, from).trimEnd().at(-2)) };
};

/** `line` with what the replacement of `old` by `now` changed, where it said the same as `old`. */
const alsoChanged = (line: Line, old: Line, now: Line): Line => {
  const [says, before, after] = [saidBy(line.text), saidBy(old.text), saidBy(now.text)];
  if (says === undefined || before === undefined || after === undefined) return line;
  const title = says.title === before.title && after.title !== before.title;
  const status = says.status === before.status && after.status !== before.status;
  return lineSaying(line, {
    ...(title ? { title: after.title } : {}),
    ...(status ? { status: after.status } : {}),
  });
};

/**
 * `edit`, of `before`, with the lines of `changes` saying what they are given:
 * everything else it does stays. Where that leaves nothing of it, the note is
 * the one before it.
 */
export const withTaskLinesSet = (
  before: EditorState,
  edit: Edit,
  changes: readonly TaskLineChange[],
): Edit => {
  const set = { ...edit, state: setTaskLines(edit.state, changes).state };
  return changesText(before, set) ? set : { ...set, state: { ...set.state, note: before.note } };
};

/**
 * `history` with each line of `replaced` in the place of the one it
 * replaced, in every state it goes back or forward to: undoing an edit does
 * not undo what was changed elsewhere meanwhile. A task line the edit itself
 * changed takes over what the edit left alone: undoing a check keeps the
 * title given to the task since.
 */
export const withLineReplaced = (history: History, replaced: ReplacedLines): History => {
  if (replaced.size === 0) return history;
  const now = new Map(replaced);
  /** The lines `to` that a step made of the lines `from`, or the other way around, take over what those did. */
  const takeOver = (from: readonly Line[], to: readonly Line[], links: boolean) => {
    for (const line of to) {
      // A line made a task, or a checkbox again, is the same line on both sides of the step.
      if ((line.taskLink === undefined && !links) || now.has(line)) continue;
      const old = links
        ? from[0]
        : from.find((one) => one.taskLink === line.taskLink && now.has(one));
      const its = old === undefined ? undefined : now.get(old);
      if (old !== undefined && its !== undefined) now.set(line, alsoChanged(line, old, its));
    }
  };
  // From the present outwards, so that what one state takes over reaches the next.
  const changedLines = ({ before, after, change }: History["undo"][number]) => ({
    before: before.note.lines.slice(change.from, change.from + change.removed),
    after: after.note.lines.slice(change.from, change.from + change.inserted),
  });
  for (const step of history.undo.toReversed()) {
    const { before, after } = changedLines(step);
    takeOver(after, before, step.taskLink !== undefined);
  }
  for (const step of history.redo.toReversed()) {
    const { before, after } = changedLines(step);
    takeOver(before, after, step.taskLink !== undefined);
  }
  const states = new Map<EditorState, EditorState>();
  const inState = (state: EditorState): EditorState => {
    const known = states.get(state);
    if (known !== undefined) return known;
    const next = state.note.lines.some((line) => now.has(line))
      ? withSelectionInside({
          note: { lines: state.note.lines.map((line) => now.get(line) ?? line) },
          selection: state.selection,
        })
      : state;
    states.set(state, next);
    return next;
  };
  const inSteps = (steps: History["undo"]) =>
    steps.map((step) => ({ ...step, before: inState(step.before), after: inState(step.after) }));
  return { ...history, undo: inSteps(history.undo), redo: inSteps(history.redo) };
};
