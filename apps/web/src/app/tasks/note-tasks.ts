/** The task lines (任務行) of the note in an editor, and the tasks they are linked to (#500). */
import { type Clock } from "@kushi/core/core/saving/index.ts";
import {
  type Day,
  dayLabel,
  localDay,
  type Task,
  type TaskStatus,
} from "@kushi/core/core/tasks/index.ts";
import { checkboxOf, taskIdOfLine, taskLinesOf } from "@kushi/core/editor/core/index.ts";
import type { EditorView, NoteTasks, TaskTag } from "../../editor/view/index.ts";
import type { TaskStore } from "./task-store.ts";
import { watchToday } from "./use-today.ts";

/** A line of the note open for the choice of what becomes of it as a task (`LineTaskMenu`). */
export type LineTaskChoice = {
  /** What is drawn after the line, which the choice is opened from. */
  readonly tag: HTMLElement;
  readonly byPointer: boolean;
  readonly title: string;
  readonly status: TaskStatus;
  /** The task the line is linked to; undefined for a checkbox. */
  readonly task: Task | undefined;
  /** Puts the task on `day`, or on none; a checkbox becomes a task first. */
  readonly onChoose: (day: Day | null) => void;
  /** 變回勾選框: the task is deleted, the line's text stays. */
  readonly onUnlink: () => void;
};

/** The tasks of one note, for the editor on it. */
export type TasksOfNote = {
  /** For the editor's options. */
  readonly forEditor: NoteTasks;
  /** Keeps what `view` shows of the tasks up to date, until the function returned is called. */
  readonly follow: (view: EditorView) => () => void;
};

const tagFor = ({ day, status }: Task, today: Day): TaskTag => {
  if (day === null) return { text: "沒排日期" };
  const text = dayLabel(day, today, status);
  if (status !== "open" || day > today) return { text };
  return { text, tone: day === today ? "today" : "overdue" };
};

export const createTasksOfNote = (options: {
  readonly store: TaskStore;
  readonly clock: Clock;
  /** Opens the choice for a line, or closes it: its line is gone. */
  readonly openChoice: (choice: LineTaskChoice | undefined) => void;
}): TasksOfNote => {
  const { store, clock, openChoice } = options;
  let view: EditorView | undefined;
  /** The tag the choice was last opened from. */
  let chosenFrom: HTMLElement | undefined;

  /** The task `id`, unless it is deleted or not there. */
  const taskOf = (id: string | undefined): Task | undefined =>
    id === undefined
      ? undefined
      : store.getSnapshot().file.tasks.find((task) => task.id === id && !task.deleted);

  /** Makes the checkbox on `line` a task on `day`: the one its ID names, deleted before, or a new one. */
  const makeTask = (on: EditorView, line: number, day: Day | null) => {
    const { note } = on.state();
    const checkbox = checkboxOf(note, line);
    if (checkbox === undefined) return;
    const { title, status } = checkbox;
    const id = taskIdOfLine(note, line);
    if (id !== undefined && store.getSnapshot().file.tasks.some((task) => task.id === id)) {
      store.change(id, { deleted: false, title, status, day });
      return;
    }
    const made = store.add(title, day, status);
    if (made !== undefined) on.linkTask(line, made);
  };

  return {
    forEditor: {
      tagOf: (id) => {
        const task = taskOf(id);
        return task === undefined ? undefined : tagFor(task, localDay(clock.now()));
      },
      choose: (line, tag, byPointer) => {
        const on = view;
        const checkbox = on === undefined ? undefined : checkboxOf(on.state().note, line);
        if (on === undefined || checkbox === undefined) return;
        const task = taskOf(taskIdOfLine(on.state().note, line));
        chosenFrom = tag;
        // A checkbox just written: the tasks may not have been read yet.
        if (store.getSnapshot().off?._tag === "NotRead") void store.read();
        openChoice({
          tag,
          byPointer,
          ...checkbox,
          task,
          onChoose: (day) => {
            const now = on.lineOfTaskTag(tag);
            if (now === undefined) return;
            if (task === undefined) makeTask(on, now, day);
            else store.change(task.id, { day });
          },
          onUnlink: () => {
            const now = on.lineOfTaskTag(tag);
            if (now === undefined || task === undefined) return;
            if (store.change(task.id, { deleted: true })) on.linkTask(now, undefined);
          },
        });
      },
      linkMoved: (id, linked) => void store.change(id, { deleted: !linked }),
    },
    follow: (followed) => {
      view = followed;
      const { note } = followed.state();
      const notRead = store.getSnapshot().off?._tag === "NotRead";
      const hasCheckbox = note.lines.some((_, line) => checkboxOf(note, line) !== undefined);
      // Most notes have nothing to do with tasks: opening one is one read.
      if (taskLinesOf(note).length > 0 || (notRead && hasCheckbox)) void store.read();
      const closeIfGone = () => {
        if (chosenFrom === undefined || chosenFrom.isConnected) return;
        chosenFrom = undefined;
        openChoice(undefined);
      };
      const stops = [
        store.subscribe(followed.refreshTaskTags),
        watchToday(clock, followed.refreshTaskTags),
        followed.onTextChange(closeIfGone),
      ];
      return () => {
        for (const stop of stops) stop();
        view = undefined;
        if (chosenFrom !== undefined) openChoice(undefined);
        chosenFrom = undefined;
      };
    },
  };
};
